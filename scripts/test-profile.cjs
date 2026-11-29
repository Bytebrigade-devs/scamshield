// GET /api/profile — the signed-in caller's own public.profiles row, and the RLS path it must take to read it.
// Rules under test are documented in the route's own doc comment (src/app/api/profile/route.ts).
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');

function load(file, dependencies = {}, environment = {}) {
  const source = fs.readFileSync(file, 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports, require: name => dependencies[name],
    Date, Object, Number, Math, Error, JSON, RegExp, Array, Promise, String, Boolean,
    ...environment,
  });
  return exports;
}

// Values created inside the VM carry a different prototype, so structural assertions are normalised through JSON.
const plain = value => JSON.parse(JSON.stringify(value));

// The real M2 modules, so the test exercises the actual client construction rather than a stand-in for it.
const plans = load('src/lib/plans.ts');
const entitlement = load('src/lib/entitlement.ts', { './plans': plans });

const ORPHAN = { user_id: 'user-1', first_name: 'Ada', last_name: 'Lovelace', created_at: '2026-11-28T23:39:50.382474+00:00' };

function harness(options = {}) {
  const {
    token = 'access-token',
    user = { id: 'user-1' },
    getUserFails = false,
    result = { data: ORPHAN, error: null },
    url = 'https://example.test',
    anonKey = 'anon-key',
  } = options;

  const clients = [];
  const reads = [];
  const filters = [];
  const subServer = load('src/lib/subscription-server.ts', {
    '@supabase/supabase-js': {
      createClient: (clientUrl, clientKey, clientOptions) => {
        clients.push({ url: clientUrl, key: clientKey, options: clientOptions });
        return {
          auth: {
            getUser: async _token => {
              if (getUserFails) return { data: { user: null }, error: { message: 'invalid JWT' } };
              return { data: { user }, error: null };
            },
          },
          from: table => ({
            select: columns => {
              const query = {
                eq: (column, value) => {
                  filters.push({ column, value });
                  return query;
                },
                maybeSingle: async () => {
                  reads.push({ table, columns });
                  return result;
                },
              };
              return query;
            },
          }),
        };
      },
    },
    './entitlement': entitlement,
    './plans': plans,
  }, { process: { env: { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey } } });

  const routes = load('src/app/api/profile/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => ({ body, ...init }) } },
    '@/lib/subscription-server': subServer,
  });

  const get = (bearer = token) =>
    routes.GET({ headers: { get: name => (name.toLowerCase() === 'authorization' ? (bearer ? `Bearer ${bearer}` : null) : null) } });

  return { routes, get, clients, reads, filters };
}

test('profile read: the caller sees their own row, read with the anon key and their own token', async () => {
  const api = harness();
  const result = await api.get();

  assert.equal(result.status, 200);
  assert.deepEqual(plain(result.body), {
    profile: {
      userId: 'user-1',
      firstName: 'Ada',
      lastName: 'Lovelace',
      displayName: 'Ada Lovelace',
      createdAt: '2026-11-28T23:39:50.382474+00:00',
    },
  });

  // The RLS pin: an authenticated PostgREST client is anon key + Authorization, never the service role.
  assert.equal(api.clients.length, 1);
  assert.equal(api.clients[0].key, 'anon-key', 'the read must run as `authenticated`, not as the service role');
  assert.deepEqual(plain(api.clients[0].options.global.headers), { Authorization: 'Bearer access-token' });
  assert.equal(api.reads.length, 1);
  assert.equal(api.reads[0].table, 'profiles');
});

test('profile read: the query applies no user_id filter of its own, so the policy is what scopes the rows', async () => {
  const api = harness();
  await api.get();
  // A filter here would replace the policy with an application-side condition and hide a broken policy.
  assert.deepEqual(plain(api.filters), [], 'the read must be scoped by RLS, not by a where clause');
  assert.equal(api.reads[0].columns.includes('user_id'), true, 'the id is still selected so the row can be checked');
});

test('profile read: no row is 200 with no profile — the page explains it, this is not an error', async () => {
  const api = harness({ result: { data: null, error: null } });
  const result = await api.get();
  assert.equal(result.status, 200);
  assert.deepEqual(plain(result.body), { profile: null });
});

test('profile read: blank name columns become an empty display name, never the word "null"', async () => {
  const api = harness({ result: { data: { ...ORPHAN, first_name: null, last_name: null }, error: null } });
  const result = await api.get();
  assert.equal(result.status, 200);
  assert.equal(result.body.profile.displayName, '');
  assert.equal(result.body.profile.firstName, '');
});

test('profile read: a row belonging to another user is refused, and its name is never returned', async () => {
  const other = { user_id: 'user-2', first_name: 'Grace', last_name: 'Hopper', created_at: null };
  const api = harness({ result: { data: other, error: null } });
  const result = await api.get();

  assert.equal(result.status, 502, 'a policy that returns the wrong row fails closed');
  assert.equal(JSON.stringify(result.body).includes('Grace'), false, 'no other user\'s name may reach the caller');
});

test('profile read: more than one row (a missing or broken policy) is refused, not truncated', async () => {
  const api = harness({ result: { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } } });
  const result = await api.get();
  assert.equal(result.status, 502);
  assert.equal(result.body.profile, undefined);
});

test('profile read: a storage error is 502, not an empty profile', async () => {
  const api = harness({ result: { data: null, error: { code: '42501', message: 'permission denied for table profiles' } } });
  const result = await api.get();
  assert.equal(result.status, 502);
  assert.match(result.body.error, /could not be read/);
});

test('profile read: no token is 401 and builds no database client', async () => {
  const api = harness();
  const result = await api.get(null);
  assert.equal(result.status, 401);
  assert.equal(api.clients.length, 0);
  assert.equal(api.reads.length, 0);
});

test('profile read: an invalid token is 401 and reads nothing', async () => {
  const api = harness({ getUserFails: true });
  const result = await api.get('stale-token');
  assert.equal(result.status, 401);
  assert.equal(api.reads.length, 0);
});

test('profile read: an unconfigured server is 503 before any lookup', async () => {
  const api = harness({ url: '', anonKey: '' });
  const result = await api.get();
  assert.equal(result.status, 503);
  assert.equal(api.clients.length, 0);
  assert.equal(api.reads.length, 0);
});

test('profile read: POST is 405 — this route reads and nothing else', () => {
  const api = harness();
  const result = api.routes.POST();
  assert.equal(result.status, 405);
  assert.equal(api.reads.length, 0);
});
