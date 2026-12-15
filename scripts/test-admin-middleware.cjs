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

function adminRouteWith(route, verifiedUser, method = "GET") {
  const adminRequest = load('src/lib/admin/request.ts', {
    'next/server': nextServer,
    '@/lib/admin/rbac': rbac,
    '@/lib/subscription-server': { verifiedUser },
  }, { Request, URL });
  return load(`src/app/api/admin/${route}/route.ts`, {
    '@/lib/admin/request': adminRequest,
    '@/lib/admin/rbac': rbac,
    '@/lib/plans': load('src/lib/plans.ts'),
    '@/lib/csv-export': load('src/lib/csv-export.ts'),
  }, { URL, Set, Response })[method];
}

function overviewWith(verifiedUser) {
  return adminRouteWith('overview', verifiedUser);
}

function overviewRequest(token) {
  return {
    ...request('/api/admin/overview', {
      cookies: token ? { scamshield_access_token: token } : {},
      headers: { 'x-admin-role': 'admin', authorization: 'Bearer ignored' },
    }),
    url: 'https://scamshield.test/api/admin/overview',
  };
}

test('overview: verifies the session cookie and returns aggregate subscribers and mock revenue for staff', async () => {
  for (const role of ['admin', 'support']) {
    const get = overviewWith(async (req) => {
      assert.equal(req.headers.get('authorization'), 'Bearer staff-session');
      return {
        user: { app_metadata: { role } },
        db: { rpc: async (name) => {
          assert.equal(name, 'm5_active_subscription_mix');
          return { data: { sentinel: 10, guardian: 25, aegis: 5 }, error: null };
        } },
      };
    });
    const res = await get(overviewRequest('staff-session'));
    assert.equal(res.status, 200);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.equal(res.body.activeSubscribers, 40);
    assert.equal(res.body.activeSubscribersByPlan.guardian, 25);
    assert.equal(res.body.mockMonthlyRevenueLkr, 39600);
    assert.equal(res.body.revenueBasis, 'monthly_list_price');
  }
});

test('overview: denies absent and invalid sessions and ignores untrusted roles', async () => {
  const get = overviewWith(async () => null);
  assert.equal((await get(overviewRequest())).status, 401);
  assert.equal((await get(overviewRequest('expired'))).status, 401);
  const nonStaff = overviewWith(async () => ({
    user: { user_metadata: { role: 'admin' } },
    db: { rpc: async () => assert.fail('Non-staff must not query the count') },
  }));
  assert.equal((await nonStaff(overviewRequest('regular-user'))).status, 403);
});

test('overview: reports verification and count failures without returning a number', async () => {
  const failedAuth = overviewWith(async () => { throw new Error('Unavailable'); });
  assert.equal((await failedAuth(overviewRequest('staff-session'))).status, 503);
  for (const result of [{ error: { code: 'PGRST202' }, data: null }, { error: null, data: null }, { error: null, data: { sentinel: 0, guardian: 0 } }]) {
    const get = overviewWith(async () => ({
      user: ADMIN_USER,
      db: { rpc: async () => result },
    }));
    const res = await get(overviewRequest('staff-session'));
    assert.equal(res.status, 502);
    assert.equal(res.body.activeSubscribers, undefined);
  }
});

function directoryRequest(query) {
  return {
    ...overviewRequest('session'),
    url: `https://scamshield.test/api/admin/users?${query}`,
  };
}

test('directory: combines filters, paginates, and returns only approved fields', async () => {
  const get = adminRouteWith('users', async () => ({
    user: SUPPORT_USER,
    db: { rpc: async (name, args) => {
      assert.equal(name, 'm5_user_directory');
      assert.equal(args.p_search, 'A% B');
      assert.equal(args.p_plan, 'guardian');
      assert.equal(args.p_status, 'active');
      assert.equal(args.p_page, 2);
      return { data: Array.from({ length: 51 }, (_, id) => ({
        id, display_name: 'Example', email: 'user@example.test', plan: 'guardian', status: 'active',
        joined_at: '2026-10-01', renews_at: '2026-11-01', internal_notes: 'must stay private',
      })), error: null };
    } },
  }));
  const result = await get(directoryRequest('search=+A%25+B+&plan=guardian&status=active&page=2'));
  assert.equal(result.status, 200);
  assert.equal(result.body.users.length, 50);
  assert.equal(result.body.nextPage, 3);
  assert.equal(result.body.users[0].name, 'Example');
  assert.equal(Object.hasOwn(result.body.users[0], 'internal_notes'), false);
});

test('directory: denies non-staff and validates filters before querying', async () => {
  let calls = 0;
  const db = { rpc: async () => { calls += 1; return { data: [] }; } };
  const denied = adminRouteWith('users', async () => ({ user: { user_metadata: { role: 'admin' } }, db }));
  const allowed = adminRouteWith('users', async () => ({ user: ADMIN_USER, db }));
  assert.equal((await denied(directoryRequest(''))).status, 403);
  for (const query of ['plan=premium', 'status=invalid', 'page=0', 'page=1.2', 'page=10000', 'search=a%00b']) {
    assert.equal((await allowed(directoryRequest(query))).status, 400);
  }
  assert.equal(calls, 0);
  const empty = await allowed(directoryRequest('status=not_subscribed'));
  assert.equal(empty.status, 200);
  assert.equal(empty.body.users.length, 0);
  assert.equal(empty.body.nextPage, null);
});

test('directory: reports read failure without returning an empty directory', async () => {
  const get = adminRouteWith('users', async () => ({
    user: ADMIN_USER,
    db: { rpc: async () => ({ error: { code: 'PGRST202' }, data: null }) },
  }));
  const result = await get(directoryRequest(''));
  assert.equal(result.status, 502);
  assert.equal(result.body.users, undefined);
});

const auditRow = {
  id: 'entry-1', created_at: '2026-12-01T00:00:00Z', admin_email: 'staff@example.test',
  admin_role: 'admin', action: 'CSV_METRICS_EXPORT', target_identifier: 'Audit log',
  details: '=1+1', ip_address: 'private',
};

function auditRequest(query = '') {
  return { ...overviewRequest('session'), url: `https://scamshield.test/api/admin/audit-logs?${query}` };
}

test('audit: admins can read a filtered page with only approved fields', async () => {
  const get = adminRouteWith('audit-logs', async () => ({
    user: ADMIN_USER,
    db: { rpc: async (name, args) => {
      assert.equal(name, 'm5_read_audit_logs');
      assert.equal(args.p_search, 'staff');
      assert.equal(args.p_action, 'CSV_METRICS_EXPORT');
      assert.equal(args.p_role, 'admin');
      assert.equal(args.p_from, '2026-12-01');
      assert.equal(args.p_to, '2026-12-07');
      assert.equal(args.p_page, 2);
      assert.equal(args.p_export, false);
      return { data: Array(51).fill(auditRow), error: null };
    } },
  }));
  const res = await get(auditRequest('search=staff&action=CSV_METRICS_EXPORT&role=admin&from=2026-12-01&to=2026-12-07&page=2'));
  assert.equal(res.status, 200);
  assert.equal(res.body.entries.length, 50);
  assert.equal(res.body.nextPage, 3);
  assert.equal(res.body.entries[0].admin, 'staff@example.test');
  assert.equal(Object.hasOwn(res.body.entries[0], 'ip_address'), false);
});

test('audit: invalid filters never read records and support export denial is recorded', async () => {
  const calls = [];
  const db = { rpc: async (name) => { calls.push(name); return { data: null }; } };
  const get = adminRouteWith('audit-logs', async () => ({ user: ADMIN_USER, db }));
  const supportGet = adminRouteWith('audit-logs', async () => ({ user: SUPPORT_USER, db }));
  assert.equal((await supportGet(auditRequest())).status, 403);
  const post = adminRouteWith('audit-logs', async () => ({ user: SUPPORT_USER, db }), 'POST');
  for (const query of ['from=2026-02-29', 'from=2026-12-01&to=2026-11-30', 'page=99999', 'role=owner']) {
    assert.equal((await get(auditRequest(query))).status, 400);
  }
  const ordinary = adminRouteWith('audit-logs', async () => ({ user: {}, db }));
  assert.equal((await ordinary(auditRequest())).status, 403);
  assert.equal((await post(auditRequest())).status, 403);
  const adminPost = adminRouteWith('audit-logs', async () => ({ user: ADMIN_USER, db }), 'POST');
  assert.equal((await adminPost({
    ...auditRequest(), headers: new Headers({ origin: 'https://other.example.test' }),
  })).status, 403);
  assert.equal((await adminPost({
    ...auditRequest(), headers: new Headers({ 'sec-fetch-site': 'same-site' }),
  })).status, 403);
  assert.deepEqual(calls, ['m5_record_export_denial']);
});

test('audit: builds a formula-safe CSV only after the audited export RPC succeeds', async () => {
  let result = { data: [auditRow], error: null };
  const post = adminRouteWith('audit-logs', async () => ({
    user: ADMIN_USER,
    db: { rpc: async (name, args) => {
      assert.equal(name, 'm5_read_audit_logs');
      assert.equal(args.p_export, true);
      return result;
    } },
  }), 'POST');
  const res = await post(auditRequest());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.match(res.headers.get('Content-Disposition'), /attachment/);
  assert.match(await res.text(), /"'=1\+1"/);
  result = { data: null, error: { code: '54000' } };
  assert.equal((await post(auditRequest())).status, 413);
  result = { data: null, error: { code: 'XX000' } };
  assert.equal((await post(auditRequest())).status, 502);
});

test('directory: administrator CSV uses audited RPC and excludes private fields', async () => {
  const post = adminRouteWith('users', async () => ({
    user: ADMIN_USER,
    db: { rpc: async (name, args) => {
      assert.equal(name, 'm5_export_user_directory');
      assert.equal(args.p_plan, 'guardian');
      return { data: [{ id: '1', display_name: '=test', email: null, plan: 'guardian',
        status: 'active', joined_at: null, renews_at: null, private_notes: 'hidden' }] };
    } },
  }), 'POST');
  const response = await post(directoryRequest('plan=guardian'));
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /"'=test"/);
  assert.doesNotMatch(csv, /hidden/);
});

test('support: staff filters and reads ticket summaries without notes', async () => {
  const get = adminRouteWith('tickets', async () => ({
    user: SUPPORT_USER,
    db: { rpc: async (name, args) => {
      assert.equal(name, 'm5_list_support_tickets');
      assert.equal(args.p_status, 'Open');
      return { data: [{ id: 'ticket', status: 'Open', internal_notes: 'private' }] };
    } },
  }));
  const response = await get(directoryRequest('status=Open'));
  assert.equal(response.status, 200);
  assert.equal(response.body.tickets[0].status, 'Open');
  assert.equal(Object.hasOwn(response.body.tickets[0], 'internal_notes'), false);
  assert.equal((await get(directoryRequest('status=invalid'))).status, 400);
});

test('support: requires a valid ticket ID and reports missing tickets and audit failures', async () => {
  let result = { data: false };
  const patch = adminRouteWith('tickets/[id]/resolve', async () => ({
    user: SUPPORT_USER,
    db: { rpc: async (name) => {
      assert.equal(name, 'm5_resolve_support_ticket');
      return result;
    } },
  }), 'PATCH');
  const request = directoryRequest('');
  const context = { params: Promise.resolve({ id: '00000000-0000-0000-0000-000000000001' }) };
  assert.equal((await patch(request, { params: Promise.resolve({ id: 'bad' }) })).status, 400);
  assert.equal((await patch(request, context)).status, 404);
  result = { data: null, error: { code: '23514' } };
  assert.equal((await patch(request, context)).status, 502);
  result = { data: true };
  assert.equal((await patch(request, context)).body.status, 'Resolved');
});

test('monitoring: returns real M5 counts, including zero, and rejects missing data', async () => {
  let data = { openSupportRequests: 0, auditEventsToday: 1, asOf: '2026-12-07T00:00:00Z' };
  const get = adminRouteWith('monitoring', async () => ({
    user: SUPPORT_USER,
    db: { rpc: async (name) => {
      assert.equal(name, 'm5_operations_summary');
      return { data };
    } },
  }));
  assert.equal((await get(directoryRequest(''))).body.openSupportRequests, 0);
  data = { asOf: '2026-12-07T00:00:00Z' };
  assert.equal((await get(directoryRequest(''))).status, 502);
});

test('analytics: signup count uses the selected rolling window and validates filters', async () => {
  const get = adminRouteWith('analytics', async () => ({
    user: SUPPORT_USER,
    db: { rpc: async (name, args) => {
      assert.equal(name, 'm5_signup_report');
      assert.equal(args.p_days, 7);
      return { data: { signupCount: 0, asOf: '2026-12-07T00:00:00Z', buckets: [], statuses: {} } };
    } },
  }));
  assert.equal((await get(directoryRequest('days=7'))).body.signupCount, 0);
  assert.equal((await get(directoryRequest('days=10'))).status, 400);
});

test('analytics: overview CSV includes signup groups and list-price revenue', async () => {
  const post = adminRouteWith('analytics', async () => ({
    user: ADMIN_USER,
    db: { rpc: async (name) => {
      assert.equal(name, 'm5_export_overview');
      return { data: {
        signups: { signupCount: 1, asOf: '2026-12-07', buckets: [
          { startAt: '2026-11-30', endAt: '2026-12-07', count: 1 },
        ], statuses: { active: 1 } },
        subscriptions: { sentinel: 10, guardian: 25, aegis: 5 },
      } };
    } },
  }), 'POST');
  const response = await post(directoryRequest('days=7'));
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /"Signups total","Last 7 days"/);
  assert.match(csv, /"Estimated monthly revenue","Total","","2026-12-07","","","39600"/);
});
