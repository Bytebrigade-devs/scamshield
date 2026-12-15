// Offline tests for the RLS probe (scripts/check-profile-rls.cjs). No network, no database:
// a fake fetch answers like PostgREST does, so the probe's expectations are pinned before it is ever
// pointed at a live project.
const assert = require('node:assert/strict');
const test = require('node:test');

const probe = require('./check-profile-rls.cjs');

const A_ID = '11111111-1111-4111-8111-111111111111';
const B_ID = '22222222-2222-4222-8222-222222222222';
const RLS_REFUSAL = {
  status: 403,
  body: { code: '42501', message: 'new row violates row-level security policy for table "profiles"', details: null, hint: null },
};

/** A fake project whose policies behave as `profiles_own_select` / `profiles_own_insert` should. */
function fakeProject(options = {}) {
  const { leakRows = false, allowForeignInsert = false, leakToAnon = false } = options;
  const rows = [
    { user_id: A_ID, first_name: 'Sahan', last_name: 'Vishwa', created_at: '2026-11-28T23:39:50Z' },
  ];
  const calls = [];

  // Response-like: the client calls `.json()`, exactly as it does against the real API.
  const json = (status, body) => ({ status, json: async () => body });

  const fetchImpl = async (url, init = {}) => {
    const headers = init.headers ?? {};
    const token = String(headers.Authorization ?? '').replace('Bearer ', '');
    const method = init.method ?? 'GET';
    calls.push({ url, method, token });

    if (url.endsWith('/auth/v1/token?grant_type=password')) {
      const { email } = JSON.parse(init.body);
      const id = email.startsWith('a@') ? A_ID : B_ID;
      return json(200, { access_token: `token-${id}`, user: { id } });
    }

    const caller = token === `token-${A_ID}` ? A_ID : token === `token-${B_ID}` ? B_ID : null;
    if (caller === null) return leakToAnon ? json(200, rows) : json(401, { message: 'permission denied for table profiles' });

    if (method === 'POST') {
      const row = JSON.parse(init.body);
      if (row.user_id !== caller) return allowForeignInsert ? json(201, [row]) : json(RLS_REFUSAL.status, RLS_REFUSAL.body);
      if (!rows.some((existing) => existing.user_id === row.user_id)) rows.push({ ...row, created_at: '2026-11-29T00:00:00Z' });
      return json(201, [row]);
    }

    // A read. RLS scopes it to the caller — unless the fake is told to leak.
    const visible = leakRows ? rows : rows.filter((row) => row.user_id === caller);
    const filter = new URL(url).searchParams.get('user_id');
    if (filter === `eq.${A_ID}` && caller === B_ID) return json(200, leakRows ? visible.filter((row) => row.user_id === A_ID) : []);
    return json(200, visible);
  };

  return { fetchImpl, calls };
}

const accountsOf = () => ({
  a: { email: 'a@example.test', password: 'pa' },
  b: { email: 'b@example.test', password: 'pb' },
});

test('all five checks pass against a project whose policies do their job', async () => {
  const project = fakeProject();
  const outcome = await probe.run({
    url: 'https://example.test',
    anonKey: 'anon-key',
    accounts: accountsOf(),
    fetchImpl: project.fetchImpl,
  });

  assert.equal(outcome.aId, A_ID);
  assert.equal(outcome.bId, B_ID);
  assert.deepEqual(outcome.checks.map((entry) => entry.ok), [true, true, true, true, true]);
  assert.equal(outcome.checks.length, 5);
});

test('a leaking select policy is reported, not silently accepted', async () => {
  const project = fakeProject({ leakRows: true });
  const outcome = await probe.run({ url: 'https://example.test', anonKey: 'anon-key', accounts: accountsOf(), fetchImpl: project.fetchImpl });

  const failed = outcome.checks.filter((entry) => !entry.ok).map((entry) => entry.name);
  // A leaking select also lets B's explicit filter through, so that check fails too — the point is
  // that the probe never reports a pass for a policy that does not scope by caller.
  assert.deepEqual(failed, ["A reads exactly A's row", "B reads exactly B's row", "B asking for A's row gets none"]);
});

test('an insert policy that accepts a foreign row is reported', async () => {
  const project = fakeProject({ allowForeignInsert: true });
  const outcome = await probe.run({ url: 'https://example.test', anonKey: 'anon-key', accounts: accountsOf(), fetchImpl: project.fetchImpl });

  const insertCheck = outcome.checks.find((entry) => entry.name.startsWith('B inserting'));
  assert.equal(insertCheck.ok, false, 'a 201 for someone else\'s uuid must fail the check');
});

test('a table readable by the anonymous key is reported', async () => {
  const project = fakeProject({ leakToAnon: true });
  const outcome = await probe.run({ url: 'https://example.test', anonKey: 'anon-key', accounts: accountsOf(), fetchImpl: project.fetchImpl });

  const anonCheck = outcome.checks.find((entry) => entry.name.startsWith('the anonymous key'));
  assert.equal(anonCheck.ok, false);
});

test('the probe gives B its own row before reading, so check 2 is not a false failure', async () => {
  const project = fakeProject();
  await probe.run({ url: 'https://example.test', anonKey: 'anon-key', accounts: accountsOf(), fetchImpl: project.fetchImpl });
  // The upsert is identifiable by its on_conflict query; the foreign insert targets A in its body.
  const upsert = project.calls.find((call) => call.method === 'POST' && call.url.includes('on_conflict=user_id'));
  assert.ok(upsert, 'B upserts its own row first');
  const writes = project.calls.filter((call) => call.method === 'POST' && call.url.includes('/rest/v1/profiles'));
  assert.equal(writes.length, 2, "exactly two writes: B's own row, then the refused foreign one");
});

test('configuration is refused with a usable list of what is missing', () => {
  const config = probe.resolveConfig([], {});
  assert.equal(config.url, '');
  assert.ok(config.problems.length >= 6, 'url, anon key and four credential fields are named');
  assert.ok(config.problems.some((problem) => problem.includes('a-email')));
});

test('credentials may come from the environment, and flags win over it', () => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://env.test/',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'env-key',
    RLS_A_EMAIL: 'a@example.test',
    RLS_A_PASSWORD: 'pa',
    RLS_B_EMAIL: 'b@example.test',
    RLS_B_PASSWORD: 'pb',
  };
  const config = probe.resolveConfig([], env);
  assert.deepEqual(config.problems, []);
  assert.equal(config.url, 'https://env.test', 'trailing slashes are stripped');
  assert.equal(config.accounts.b.password, 'pb');

  const overridden = probe.resolveConfig(['--b-email', 'other@example.test'], env);
  assert.equal(overridden.accounts.b.email, 'other@example.test');
});

test('two logins that resolve to one account are refused', async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith('/auth/v1/token?grant_type=password')) return { status: 200, json: async () => ({ access_token: 'same', user: { id: A_ID } }) };
    return { status: 200, json: async () => [] };
  };
  await assert.rejects(
    () => probe.run({ url: 'https://example.test', anonKey: 'k', accounts: accountsOf(), fetchImpl }),
    /same account/,
  );
});
