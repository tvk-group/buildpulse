import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

export const USER_ID = '10000000-0000-4000-8000-000000000001';
export const OTHER_ID = '20000000-0000-4000-8000-000000000002';
export const POST_ID = '30000000-0000-4000-8000-000000000003';
export const REQUEST_ID = '40000000-0000-4000-8000-000000000004';

// This is an HTTP-handler test double, not a PostgreSQL or PostgREST emulator.
// Every awaited query must match an explicit expectation. Unexpected reads fail.
export function scriptedDb(steps = [], {user = {id: USER_ID}, authError = null} = {}) {
  const calls = [];
  let index = 0;
  const db = {
    calls,
    auth: {async getUser() {return {data: {user}, error: authError};}},
    from(table) {
      const call = {table, operations: []};
      let settled;
      const query = {
        then(resolve, reject) {
          if (!settled) {
            settled = Promise.resolve().then(() => {
              const step = steps[index++];
              calls.push(call);
              assert.ok(step, `Unexpected database query: ${JSON.stringify(call)}`);
              assert.equal(table, step.table);
              step.check?.(call);
              if (step.throw) throw step.throw;
              return step.result ?? {data: null, error: null};
            });
          }
          return settled.then(resolve, reject);
        }
      };
      for (const method of ['select','eq','neq','gte','in','order','limit','insert','update','delete','upsert','single','maybeSingle']) {
        query[method] = (...args) => {call.operations.push({method, args}); return query;};
      }
      return query;
    },
    assertComplete() {assert.equal(index, steps.length, `Expected ${steps.length} queries, saw ${index}`);}
  };
  return db;
}

export function operation(call, method) {
  return call.operations.find(x => x.method === method)?.args;
}
export function hasFilter(call, column, value) {
  return call.operations.some(x => x.method === 'eq' && x.args[0] === column && x.args[1] === value);
}
export function assertOwnerFilter(call) {assert.ok(hasFilter(call, 'user_id', USER_ID));}
export function assertPublicPostFilters(call) {
  assert.ok(hasFilter(call, 'post.status', 'published'));
  assert.ok(hasFilter(call, 'post.visibility', 'public'));
  assert.match(operation(call, 'select')[0], /post:buildpulse_social_posts!inner/);
}

export async function loadRoute(relativePath, {db = null, admin = null} = {}) {
  const url = new URL(`../../${relativePath}`, import.meta.url);
  const source = await readFile(url, 'utf8');
  const context = vm.createContext({URL, Request, Response, Headers, Date, console});
  const dependencies = {
    'next/server': {NextRequest: Request, NextResponse: {json: (body, init) => Response.json(body, init)}},
    'next/headers': {cookies: async () => ({})},
    '@/utils/supabase/server': {createClientSafe: () => db},
    '@/lib/supabase/admin': {createAdminClient: () => admin}
  };
  const module = new vm.SourceTextModule(stripTypeScriptTypes(source, {mode: 'strip'}), {
    context, identifier: url.href
  });
  await module.link(specifier => {
    assert.ok(Object.hasOwn(dependencies, specifier), `Unapproved route dependency: ${specifier}`);
    const values = dependencies[specifier];
    return new vm.SyntheticModule(Object.keys(values), function () {
      for (const [name, value] of Object.entries(values)) this.setExport(name, value);
    }, {context, identifier: specifier});
  });
  await module.evaluate();
  return module.namespace;
}

export function request(path, body, method = 'POST') {
  return new Request(`https://buildpulse.invalid${path}`, {
    method,
    ...(method === 'GET' ? {} : {headers: {'content-type': 'application/json'}, body: JSON.stringify(body)})
  });
}
