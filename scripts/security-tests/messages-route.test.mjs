import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRoute, scriptedDb, request, operation, hasFilter, USER_ID, OTHER_ID, POST_ID} from './route-harness.mjs';

const path = 'src/app/api/social/messages/route.ts';
const table = 'buildpulse_social_messages';
const payload = {conversationId: POST_ID, ciphertext: 'encrypted-data', nonce: 'nonce-value', clientMessageId: 'client-message-1', keyVersion: 1};
const rate = (count = 0, error = null) => ({table, result: {count, error}, check(call) {
  assert.ok(hasFilter(call, 'sender_id', USER_ID));
  assert.equal(operation(call, 'select')[1].head, true);
}});
const insert = (data = {id: 'message-1', created_at: '2026-12-07T10:00:00Z'}, error = null, check) => ({table, result: {data, error}, check});

test('message POST requires a configured client', async () => {
  const route = await loadRoute(path);
  assert.equal((await route.POST(request('/api/social/messages', payload))).status, 503);
});
test('message POST rejects unauthenticated requests without a query', async () => {
  const db = scriptedDb([], {user: null});
  const route = await loadRoute(path, {db});
  assert.equal((await route.POST(request('/api/social/messages', payload))).status, 401);
  db.assertComplete();
});
test('message POST validates ciphertext metadata before querying', async () => {
  const db = scriptedDb();
  const route = await loadRoute(path, {db});
  for (const invalid of [
    {...payload, conversationId: 'invalid'}, {...payload, ciphertext: 'short'},
    {...payload, ciphertext: 'x'.repeat(100001)}, {...payload, nonce: 'x'.repeat(1001)},
    {...payload, clientMessageId: 'x'.repeat(201)}, {...payload, ciphertext: {value: 'not ciphertext'}}
  ]) assert.equal((await route.POST(request('/api/social/messages', invalid))).status, 400);
  db.assertComplete();
});
test('message POST rejects noninteger, out-of-range and coerced key versions', async () => {
  const db = scriptedDb();
  const route = await loadRoute(path, {db});
  for (const keyVersion of [0, -1, 100001, 1.5, '2', true, null, {}]) {
    const res = await route.POST(request('/api/social/messages', {...payload, keyVersion}));
    assert.equal(res.status, 400, `keyVersion=${JSON.stringify(keyVersion)}`);
  }
  db.assertComplete();
});
test('message POST accepts the documented numeric bounds and defaults an omitted keyVersion', async () => {
  const expected = [1, 100000, 1];
  const steps = expected.flatMap(keyVersion => [rate(), insert(undefined, null, call => assert.equal(operation(call, 'insert')[0].key_version, keyVersion))]);
  const db = scriptedDb(steps);
  const route = await loadRoute(path, {db});
  for (const body of [payload, {...payload, keyVersion: 100000}, {conversationId: POST_ID, ciphertext: payload.ciphertext, nonce: payload.nonce, clientMessageId: payload.clientMessageId}]) {
    assert.equal((await route.POST(request('/api/social/messages', body))).status, 200);
  }
  db.assertComplete();
});
test('message POST derives sender and timestamp authority from authenticated/backend state', async () => {
  const db = scriptedDb([rate(), insert(undefined, null, call => {
    const row = operation(call, 'insert')[0];
    assert.equal(row.sender_id, USER_ID);
    assert.equal(row.conversation_id, POST_ID);
    assert.equal(Object.hasOwn(row, 'created_at'), false);
    assert.equal(Object.hasOwn(row, 'expires_at'), false);
  })]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/social/messages', {...payload, sender_id: OTHER_ID, created_at: '2099-01-01', expires_at: '2000-01-01'}));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).message.created_at, '2026-12-07T10:00:00Z');
  db.assertComplete();
});
test('message POST fails closed if the preflight rate query fails', async () => {
  const db = scriptedDb([rate(null, {message: 'database detail'})]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/social/messages', payload));
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {ok: false, error: 'rate_check_failed'});
  db.assertComplete();
});
test('message POST reports preflight exhaustion as 429 with bounded retry guidance', async () => {
  const db = scriptedDb([rate(30)]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/social/messages', payload));
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), '60');
  db.assertComplete();
});
test('message POST maps database-authoritative rate rejection to 429', async () => {
  const db = scriptedDb([rate(29), insert(null, {code: 'P0001', message: 'message_rate_limited'})]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/social/messages', payload));
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), '60');
  assert.deepEqual(await res.json(), {ok: false, error: 'rate_limited'});
  db.assertComplete();
});
test('message POST maps database payload rejection to 400', async () => {
  const db = scriptedDb([rate(), insert(null, {code: '22023', message: 'invalid_ciphertext_message'})]);
  const route = await loadRoute(path, {db});
  const res = await route.POST(request('/api/social/messages', payload));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), {ok: false, error: 'invalid_ciphertext_message'});
  db.assertComplete();
});
test('message POST reports transient transaction failures without retrying the insert', async () => {
  for (const code of ['40001','40P01','55P03']) {
    const db = scriptedDb([rate(), insert(null, {code, message: 'private backend details'})]);
    const route = await loadRoute(path, {db});
    const res = await route.POST(request('/api/social/messages', payload));
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), {ok: false, error: 'message_retry_required'});
    db.assertComplete();
  }
});
test('message POST preserves authorization failures and does not classify arbitrary text as a rate rejection', async () => {
  for (const error of [{code: '42501', message: 'not authorized'}, {code: '42501', message: 'message_rate_limited'}, {code: 'P0001', message: 'different failure'}]) {
    const db = scriptedDb([rate(), insert(null, error)]);
    const route = await loadRoute(path, {db});
    const res = await route.POST(request('/api/social/messages', payload));
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), {ok: false, error: 'message_send_failed'});
    db.assertComplete();
  }
});
test('message GET remains conversation-scoped, bounded and chronological', async () => {
  const db = scriptedDb([{table, result: {data: [{id: 'new'},{id: 'old'}], error: null}, check(call) {
    assert.ok(hasFilter(call, 'conversation_id', POST_ID));
    assert.equal(operation(call, 'limit')[0], 100);
  }}]);
  const route = await loadRoute(path, {db});
  const res = await route.GET(request(`/api/social/messages?conversationId=${POST_ID}`, undefined, 'GET'));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).messages, [{id: 'old'},{id: 'new'}]);
  db.assertComplete();
});
