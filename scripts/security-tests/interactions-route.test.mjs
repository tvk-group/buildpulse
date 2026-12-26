import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRoute, scriptedDb, request, operation, hasFilter, assertPublicPostFilters, USER_ID, POST_ID} from './route-harness.mjs';

const path = 'src/app/api/social/interactions/route.ts';
const getRequest = () => request(`/api/social/interactions?postId=${POST_ID}`, undefined, 'GET');
const post = (data = {id: POST_ID}, error = null) => ({
  table: 'buildpulse_social_posts', result: {data, error}, check(call) {
    assert.ok(hasFilter(call, 'id', POST_ID));
    assert.ok(hasFilter(call, 'status', 'published'));
    assert.ok(hasFilter(call, 'visibility', 'public'));
  }
});
const comments = (data = [], error = null) => ({
  table: 'buildpulse_social_comments', result: {data, error}, check(call) {
    assertPublicPostFilters(call);
    assert.ok(hasFilter(call, 'post_id', POST_ID));
    assert.ok(hasFilter(call, 'status', 'published'));
    assert.equal(operation(call, 'limit')[0], 200);
  }
});
const reactions = (data = [], error = null) => ({
  table: 'buildpulse_social_reactions', result: {data, error}, check(call) {
    assertPublicPostFilters(call);
    assert.ok(hasFilter(call, 'post_id', POST_ID));
    assert.doesNotMatch(operation(call, 'select')[0], /user_id/);
  }
});
const profiles = (data = [], error = null) => ({
  table: 'buildpulse_social_profiles', result: {data, error},
  check(call) {assert.ok(hasFilter(call, 'discoverable', true));}
});

test('GET requires server backend configuration', async () => {
  const route = await loadRoute(path);
  assert.equal((await route.GET(getRequest())).status, 503);
});
test('GET rejects an invalid post ID without querying', async () => {
  const admin = scriptedDb();
  const route = await loadRoute(path, {admin});
  assert.equal((await route.GET(request('/api/social/interactions?postId=bad', undefined, 'GET'))).status, 400);
  admin.assertComplete();
});
test('GET cannot read children when the published/public parent query returns no row', async () => {
  const admin = scriptedDb([post(null)]);
  const route = await loadRoute(path, {admin});
  const res = await route.GET(getRequest());
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), {ok: false, error: 'post_unavailable'});
  admin.assertComplete();
});
test('GET fails closed on parent lookup error and never reads children', async () => {
  const admin = scriptedDb([post(null, {message: 'sensitive provider detail'})]);
  const route = await loadRoute(path, {admin});
  const res = await route.GET(getRequest());
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {ok: false, error: 'interactions_unavailable'});
  admin.assertComplete();
});
test('GET preserves public empty-state contract with visibility checked in both child statements', async () => {
  const admin = scriptedDb([post(), comments(), reactions()]);
  const route = await loadRoute(path, {admin});
  const res = await route.GET(getRequest());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {ok: true, reactions: {like: 0, insightful: 0, support: 0}, comments: []});
  admin.assertComplete();
});
for (const failingTable of ['comments','reactions']) {
  test(`GET returns no partial interaction data on ${failingTable} query error`, async () => {
    const error = {message: 'internal failure'};
    const admin = scriptedDb([post(), comments([], failingTable === 'comments' ? error : null), reactions([], failingTable === 'reactions' ? error : null)]);
    const route = await loadRoute(path, {admin});
    const res = await route.GET(getRequest());
    assert.equal(res.status, 503);
    assert.equal((await res.json()).ok, false);
    admin.assertComplete();
  });
}
const comment = {id: 'comment-1', author_id: USER_ID, parent_id: null, body: 'Visible comment', created_at: '2026-12-07T10:00:00Z', post: {status: 'published', visibility: 'public'}};
test('GET returns public comments/authors and aggregates only supported reactions', async () => {
  const author = {user_id: USER_ID, handle: 'member_one', display_name: 'Member'};
  const admin = scriptedDb([
    post(), comments([comment]), reactions([{reaction: 'like'},{reaction: 'like'},{reaction: 'support'},{reaction: 'unknown'}]),
    {...profiles([author]), check(call) {
      assert.ok(hasFilter(call, 'discoverable', true));
      const ids = operation(call, 'in');
      assert.equal(ids[0], 'user_id');
      assert.deepEqual(Array.from(ids[1]), [USER_ID]);
    }}
  ]);
  const route = await loadRoute(path, {admin});
  const res = await route.GET(getRequest());
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data.reactions, {like: 2, insightful: 0, support: 1});
  assert.deepEqual(data.comments[0].author, author);
  assert.equal(data.comments[0].body, 'Visible comment');
  assert.equal(Object.hasOwn(data.comments[0], 'post'), false);
  admin.assertComplete();
});
test('GET preserves a public comment with null author when its profile is private or unavailable', async () => {
  const admin = scriptedDb([post(), comments([comment]), reactions(), profiles()]);
  const route = await loadRoute(path, {admin});
  const res = await route.GET(getRequest());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).comments[0].author, null);
  admin.assertComplete();
});
test('GET sanitizes profile query failures', async () => {
  const admin = scriptedDb([post(), comments([comment]), reactions(), profiles(null, {message: 'private detail'})]);
  const route = await loadRoute(path, {admin});
  const res = await route.GET(getRequest());
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {ok: false, error: 'interactions_unavailable'});
  admin.assertComplete();
});
test('POST still requires authentication before any service write', async () => {
  const db = scriptedDb([], {user: null});
  const admin = scriptedDb();
  const route = await loadRoute(path, {db, admin});
  assert.equal((await route.POST(request('/api/social/interactions', {action: 'comment', postId: POST_ID, body: 'Hello'}))).status, 401);
  db.assertComplete();
  admin.assertComplete();
});
