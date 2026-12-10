import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRoute, scriptedDb, request, operation, hasFilter, assertOwnerFilter, USER_ID, REQUEST_ID} from './route-harness.mjs';

const path = 'src/app/api/account/deletion/route.ts';
const table = 'buildpulse_account_deletion_requests';
const confirm = {confirm: 'DELETE MY BUILDPULSE ACCOUNT'};
const eligibleAt = '2026-12-14T13:15:02.000Z';
const lookup = (data, error = null) => ({table, result: {data, error}, check: assertOwnerFilter});
const write = (data, error = null, check) => ({table, result: {data, error}, check});

test('POST requires a configured backend', async () => {
  const route = await loadRoute(path);
  assert.equal((await route.POST(request('/api/account/deletion', confirm))).status, 503);
});
test('POST requires a verified user and performs no query when signed out', async () => {
  const db = scriptedDb([], {user: null});
  const route = await loadRoute(path, {db});
  assert.equal((await route.POST(request('/api/account/deletion', confirm))).status, 401);
  db.assertComplete();
});
test('POST rejects absent or incorrect explicit confirmation', async () => {
  const db = scriptedDb();
  const route = await loadRoute(path, {db});
  assert.equal((await route.POST(request('/api/account/deletion', {confirm: 'delete'}))).status, 400);
  db.assertComplete();
});
test('POST fails closed if status lookup fails', async () => {
  const db = scriptedDb([lookup(null, {code: '08006', message: 'internal detail'})]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/account/deletion', confirm));
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'deletion_status_failed');
  db.assertComplete();
});
test('POST preserves pending idempotency and returns the recorded database deadline', async () => {
  const db = scriptedDb([lookup({id: REQUEST_ID, status: 'pending', eligible_at: eligibleAt})]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/account/deletion', confirm));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {ok: true, idempotent: true, eligibleAt});
  db.assertComplete();
});
for (const status of ['processing','completed']) {
  test(`POST refuses a ${status} request`, async () => {
    const db = scriptedDb([lookup({id: REQUEST_ID, status})]);
    const route = await loadRoute(path, {db});
    assert.equal((await route.POST(request('/api/account/deletion', confirm))).status, 409);
    db.assertComplete();
  });
}
test('POST inserts only owner and pending status and returns trigger-produced deadline', async () => {
  const db = scriptedDb([lookup(null), write({status: 'pending', eligible_at: eligibleAt}, null, call => {
    assert.deepEqual(JSON.parse(JSON.stringify(operation(call, 'insert')[0])), {user_id: USER_ID, status: 'pending'});
    assert.ok(operation(call, 'select'));
  })]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/account/deletion', confirm));
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), {ok: true, eligibleAt});
  db.assertComplete();
});
for (const status of ['cancelled','failed']) {
  test(`POST restarts ${status} using an owner/status compare-and-set`, async () => {
    const db = scriptedDb([lookup({id: REQUEST_ID, status}), write({status: 'pending', eligible_at: eligibleAt}, null, call => {
      assert.deepEqual(JSON.parse(JSON.stringify(operation(call, 'update')[0])), {status: 'pending'});
      assertOwnerFilter(call);
      assert.ok(hasFilter(call, 'id', REQUEST_ID));
      assert.ok(hasFilter(call, 'status', status));
      assert.ok(operation(call, 'select'));
    })]);
    const route = await loadRoute(path, {db});
    assert.equal((await route.POST(request('/api/account/deletion', confirm))).status, 201);
    db.assertComplete();
  });
}
test('POST reports a concurrent state change when update affects zero rows', async () => {
  const db = scriptedDb([lookup({id: REQUEST_ID, status: 'cancelled'}), write(null)]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/account/deletion', confirm));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).ok, false);
  db.assertComplete();
});
test('POST maps a concurrent first-request uniqueness conflict to 409', async () => {
  const db = scriptedDb([lookup(null), write(null, {code: '23505'})]);
  const route = await loadRoute(path, {db});
  assert.equal((await route.POST(request('/api/account/deletion', confirm))).status, 409);
  db.assertComplete();
});
test('POST never fabricates a deadline when the returned row is invalid', async () => {
  const db = scriptedDb([lookup(null), write({status: 'pending', eligible_at: null})]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/account/deletion', confirm));
  assert.equal(res.status, 500);
  assert.equal((await res.json()).ok, false);
  db.assertComplete();
});
test('DELETE verifies an actual owner-scoped pending-to-cancelled transition', async () => {
  const db = scriptedDb([write({status: 'cancelled'}, null, call => {
    assertOwnerFilter(call);
    assert.ok(hasFilter(call, 'status', 'pending'));
    assert.deepEqual(JSON.parse(JSON.stringify(operation(call, 'update')[0])), {status: 'cancelled'});
    assert.ok(operation(call, 'select'));
  })]);
  const route = await loadRoute(path, {db});
  const res = await route.DELETE();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {ok: true});
  db.assertComplete();
});
test('DELETE reports a conflict rather than success when RLS/state matches zero rows', async () => {
  const db = scriptedDb([write(null)]);
  const route = await loadRoute(path, {db});
  const res = await route.DELETE();
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'deletion_not_pending');
  db.assertComplete();
});
test('DELETE returns a sanitized database failure', async () => {
  const db = scriptedDb([write(null, {code: '42501', message: 'secret database detail'})]);
  const route = await loadRoute(path, {db});
  const res = await route.DELETE();
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), {ok: false, error: 'deletion_cancel_failed'});
  db.assertComplete();
});
test('GET remains owner-scoped and preserves the status contract', async () => {
  const db = scriptedDb([lookup({status: 'pending', eligible_at: eligibleAt})]);
  const route = await loadRoute(path, {db});
  const res = await route.GET();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {ok: true, request: {status: 'pending', eligible_at: eligibleAt}});
  db.assertComplete();
});
