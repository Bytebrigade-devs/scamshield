// src/middleware.ts — the admin gate must derive the role only from a
// server-verified Supabase token, never from client-supplied cookies/headers.
// Uses the same transpile-and-inject harness as scripts/test-usage.cjs.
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

const rbac = load('src/lib/admin/rbac.ts');

const nextServer = {
  NextResponse: {
    json: (body, init) => ({ kind: 'json', body, ...init }),
    next: (opts) => ({ kind: 'next', headers: opts && opts.request ? opts.request.headers : undefined }),
  },
};

// users[token] -> the answer Supabase auth.getUser would give for that token.
function middlewareWith(users, env = { NEXT_PUBLIC_SUPABASE_URL: 'https://test.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key' }) {
  const supabase = {
    createClient: () => ({
      auth: {
        getUser: async (token) => {
          const answer = users[token];
          if (!answer) return { data: { user: null }, error: { message: 'invalid token' } };
          if (answer instanceof Error) throw answer;
          return { data: { user: answer }, error: null };
        },
      },
    }),
  };
  return load('src/middleware.ts', {
    'next/server': nextServer,
    '@supabase/supabase-js': supabase,
    '@/lib/admin/rbac': rbac,
  }, { process: { env }, Headers }).middleware;
}

function request(pathname, { cookies = {}, headers = {} } = {}) {
  return {
    nextUrl: { pathname },
    cookies: { get: name => (name in cookies ? { value: cookies[name] } : undefined) },
    headers: new Headers(headers),
  };
}

const ADMIN_USER = { app_metadata: { role: 'admin' } };
const SUPPORT_USER = { app_metadata: { role: 'support' } };

test('middleware: a forged admin role cookie without a verified token is denied', async () => {
  const middleware = middlewareWith({});
  const page = await middleware(request('/admin', { cookies: { scamshield_admin_role: 'admin' } }));
  assert.equal(page.kind, 'next');
  assert.equal(page.headers.get('x-admin-role'), 'none', 'a client-set role cookie must not grant a role');

  const api = await middleware(request('/api/admin/users', { cookies: { scamshield_admin_role: 'admin' } }));
  assert.equal(api.kind, 'json');
  assert.equal(api.status, 403);
  assert.equal(api.body.code, 'UNAUTHORIZED_ADMIN_ROLE');
});

test('middleware: a forged x-admin-role header is stripped, not trusted', async () => {
  const middleware = middlewareWith({});
  const res = await middleware(request('/admin', { headers: { 'x-admin-role': 'admin' } }));
  assert.equal(res.kind, 'next');
  assert.equal(res.headers.get('x-admin-role'), 'none', 'client-supplied role header must be overwritten');
});

test('middleware: an invalid or expired token is denied (fail closed)', async () => {
  const middleware = middlewareWith({});
  const res = await middleware(request('/admin', { cookies: { scamshield_access_token: 'expired-token' } }));
  assert.equal(res.headers.get('x-admin-role'), 'none');
});

test('middleware: a forged alg:none or untrusted JWT token fails auth.getUser verification', async () => {
  const middleware = middlewareWith({});
  const forgedToken = "eyJhbGciOiJub25lIn0.eyJhcHBfbWV0YWRhdGEiOnsicm9sZSI6ImFkbWluIn19.";
  const res = await middleware(request('/admin', { cookies: { scamshield_access_token: forgedToken } }));
  assert.equal(res.headers.get('x-admin-role'), 'none', 'unsigned / forged tokens must be rejected');
});

test('middleware: a verification outage fails closed', async () => {
  const middleware = middlewareWith({ 'tok-admin': new Error('network down') });
  const res = await middleware(request('/admin', { cookies: { scamshield_access_token: 'tok-admin' } }));
  assert.equal(res.headers.get('x-admin-role'), 'none');
});

test('middleware: missing Supabase configuration fails closed', async () => {
  const middleware = middlewareWith({ 'tok-admin': ADMIN_USER }, {});
  const res = await middleware(request('/admin', { cookies: { scamshield_access_token: 'tok-admin' } }));
  assert.equal(res.headers.get('x-admin-role'), 'none');
});

test('middleware: user_metadata role alone never grants access', async () => {
  const middleware = middlewareWith({ 'tok-spoof': { app_metadata: {}, user_metadata: { role: 'admin' } } });
  const res = await middleware(request('/admin', { cookies: { scamshield_access_token: 'tok-spoof' } }));
  assert.equal(res.headers.get('x-admin-role'), 'none', 'user_metadata is user-writable and must not be trusted');
});

test('middleware: a verified app_metadata admin role passes page and API gates', async () => {
  const middleware = middlewareWith({ 'tok-admin': ADMIN_USER });
  const page = await middleware(request('/admin', { cookies: { scamshield_access_token: 'tok-admin' } }));
  assert.equal(page.headers.get('x-admin-role'), 'admin');
  const api = await middleware(request('/api/admin/users', { cookies: { scamshield_access_token: 'tok-admin' } }));
  assert.equal(api.kind, 'next');
  assert.equal(api.headers.get('x-admin-role'), 'admin');
});

test('middleware: a verified support role passes, and a forged header cannot upgrade it', async () => {
  const middleware = middlewareWith({ 'tok-support': SUPPORT_USER });
  const res = await middleware(request('/admin', {
    cookies: { scamshield_access_token: 'tok-support' },
    headers: { 'x-admin-role': 'admin' },
  }));
  assert.equal(res.headers.get('x-admin-role'), 'support', 'verified role wins over any client header');
});

test('middleware: non-admin paths pass through untouched', async () => {
  const middleware = middlewareWith({});
  const res = await middleware(request('/pricing'));
  assert.equal(res.kind, 'next');
  assert.equal(res.headers, undefined);
});
