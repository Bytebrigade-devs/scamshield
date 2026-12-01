// GET /api/usage — the caller's own quota counters, and the arithmetic that must agree with the gate.
// Rules under test are documented in src/lib/usage-read.ts and src/app/api/usage/route.ts.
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

const plain = value => JSON.parse(JSON.stringify(value));
const usageRead = load('src/lib/usage-read.ts');
const allowanceWindow = load('src/lib/scam-checker/boundary/allowance-window.ts');
// The route reads the real clock, so the fixtures are anchored to it rather than to a fixed date:
// a hard-coded "now" silently becomes a stale window once the wall clock passes it (caught 29 Nov).
const NOW = Date.now();

function bucket(overrides = {}) {
  return {
    id: 'bucket-1',
    subjectKey: 'user-1',
    periodKind: 'daily',
    periodStart: NOW - 3_600_000,
    periodEnd: NOW + 3_600_000,
    limitCount: 5,
    completedCount: 3,
    reservedCount: 0,
    updatedAt: NOW,
    ...overrides,
  };
}

// ---- the arithmetic ----

test('usage arithmetic: a live bucket reports its own counts and the remaining headroom', () => {
  const view = usageRead.windowUsage(bucket(), 5, NOW);
  assert.deepEqual(plain(view), {
    used: 3,
    inProgress: 0,
    limit: 5,
    remaining: 2,
    resetsAt: new Date(NOW + 3_600_000).toISOString(),
  });
});

test('usage arithmetic: a check in flight already holds its slot, so it is subtracted from remaining', () => {
  const view = usageRead.windowUsage(bucket({ completedCount: 2, reservedCount: 1 }), 5, NOW);
  assert.equal(view.used, 2, 'only completed checks are "used"');
  assert.equal(view.inProgress, 1);
  assert.equal(view.remaining, 2, 'the gate will refuse on completed + reserved, so this must match');
});

test('usage arithmetic: an ended window reads as zero and claims no reset time', () => {
  const stale = bucket({ periodEnd: NOW - 1 });
  const view = usageRead.windowUsage(stale, 5, NOW);
  assert.equal(view.used, 0, "yesterday's count is not today's usage");
  assert.equal(view.remaining, 5);
  assert.equal(view.resetsAt, null);
});

test('usage arithmetic: an unconfigured limit stays null instead of inventing a number', () => {
  const view = usageRead.windowUsage(bucket({ limitCount: null }), null, NOW);
  assert.equal(view.limit, null);
  assert.equal(view.remaining, null);
});

test('usage arithmetic: remaining never goes negative when a bucket overshoots', () => {
  const view = usageRead.windowUsage(bucket({ completedCount: 9 }), 5, NOW);
  assert.equal(view.remaining, 0);
});

test('usage arithmetic: the bucket limit wins over the plan limit, because it is what the gate enforced', () => {
  const view = usageRead.windowUsage(bucket({ limitCount: 600 }), 15, NOW);
  assert.equal(view.limit, 600);
});

test('usage arithmetic: a trial uses the trial window and a paid plan the monthly one', () => {
  const trial = bucket({ periodKind: 'trial', limitCount: 15, completedCount: 4 });
  const monthly = bucket({ periodKind: 'monthly', limitCount: 200, completedCount: 41 });

  const trialView = usageRead.allowanceUsage(trial, monthly, { trialTotalChecks: 15, monthlyChecks: 15 }, NOW);
  assert.equal(trialView.kind, 'trial');
  assert.equal(trialView.usage.limit, 15);
  assert.equal(trialView.usage.used, 4);

  const paidView = usageRead.allowanceUsage(trial, monthly, { trialTotalChecks: null, monthlyChecks: 200 }, NOW);
  assert.equal(paidView.kind, 'monthly');
  assert.equal(paidView.usage.limit, 200);
  assert.equal(paidView.usage.used, 41);
});

test('usage arithmetic: a paid plan with no bucket yet reports zero used against its plan limit', () => {
  const view = usageRead.allowanceUsage(null, null, { trialTotalChecks: null, monthlyChecks: 200 }, NOW);
  assert.equal(view.kind, 'monthly');
  assert.equal(view.usage.used, 0);
  assert.equal(view.usage.limit, 200);
  assert.equal(view.usage.resetsAt, null);
});

test('usage arithmetic: no active plan reports no allowance window at all', () => {
  const view = usageRead.allowanceUsage(null, null, null, NOW);
  assert.equal(view.kind, null);
  assert.equal(view.usage.limit, null);
  assert.equal(view.usage.used, 0);
});

// ---- the route ----

const LIMITS = { monthlyChecks: 200, dailyChecks: 15, trialTotalChecks: null, inputCharacters: 2000, checksPerMinute: 5 };

function harness(options = {}) {
  const {
    context = { kind: 'verified', user: { id: 'user-1' }, entitlement: { limits: LIMITS } },
    selection = {
      mode: 'durable',
      persistence: { quota: { latestBucket: async ({ periodKind }) => options.buckets?.[periodKind] ?? null } },
    },
    countingFails = false,
  } = options;

  const asked = [];
  const fakeSelection = countingFails
    ? { mode: 'durable', persistence: { quota: { latestBucket: async () => { throw new Error('query failed'); } } } }
    : selection.mode === 'durable'
      ? {
          ...selection,
          persistence: {
            ...selection.persistence,
            quota: {
              ...selection.persistence.quota,
              latestBucket: async (key) => { asked.push({ ...key }); return selection.persistence.quota.latestBucket(key); },
            },
          },
        }
      : selection;

  const routes = load('src/app/api/usage/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => ({ body, ...init }) } },
    '@/lib/subscription-server': { getSubscriptionContext: async () => context },
    '@/lib/usage-read': usageRead,
    '@/lib/scam-checker/boundary/allowance-window': allowanceWindow,
    '../feedback-support': { selection: fakeSelection },
  });

  return { routes, asked };
}

test('usage route: a durable store answers the caller\'s own daily and allowance windows', async () => {
  const { routes, asked } = harness({
    buckets: {
      daily: bucket({ completedCount: 3, limitCount: 15 }),
      monthly: bucket({ periodKind: 'monthly', completedCount: 41, limitCount: 200 }),
    },
  });
  const result = await routes.GET();

  assert.equal(result.status, 200);
  const usage = result.body.usage;
  assert.equal(usage.available, true);
  assert.deepEqual(plain(usage.daily), { used: 3, inProgress: 0, limit: 15, remaining: 12, resetsAt: new Date(NOW + 3_600_000).toISOString() });
  assert.equal(usage.allowance.kind, 'monthly');
  assert.equal(usage.allowance.usage.used, 41);
  assert.equal(usage.allowance.usage.remaining, 159);
  // The subject is the verified session's id, never a value the browser sends.
  assert.deepEqual(asked.map(entry => entry.subjectKey), ['user-1', 'user-1', 'user-1']);
});

test('usage route: the in-memory store is refused as a source of numbers', async () => {
  const { routes } = harness({ selection: { mode: 'memory', persistence: {} } });
  const result = await routes.GET();
  assert.equal(result.status, 200);
  assert.deepEqual(plain(result.body.usage), { available: false, reason: 'not-durable' });
});

test('usage route: no session is 401, and no counter is read', async () => {
  const { routes, asked } = harness({ context: { kind: 'unauthenticated' } });
  const result = await routes.GET();
  assert.equal(result.status, 401);
  assert.deepEqual(asked, []);
});

test('usage route: an unreadable subscription is 502, not an empty usage card', async () => {
  const { routes } = harness({ context: { kind: 'unavailable' } });
  const result = await routes.GET();
  assert.equal(result.status, 502);
  assert.equal(result.body.usage, undefined);
});

test('usage route: a counting failure is 502 with no totals in the body', async () => {
  const { routes } = harness({ countingFails: true });
  const result = await routes.GET();
  assert.equal(result.status, 502);
  assert.equal(JSON.stringify(result.body).includes('remaining'), false);
});

test('usage route: POST is 405', () => {
  const { routes } = harness();
  assert.equal(routes.POST().status, 405);
});

// ---- anchored plan month (owner instruction, 1 Dec 2026) ----

test('usage route: an anchored plan reads the bucket for ITS window, not the newest monthly row', async () => {
  const now = new Date(NOW);
  const anchor = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 5, 13, 58);
  const windowEnd = allowanceWindow.addMonthsClamped(anchor, 1);
  const calls = [];
  const quotas = {
    latestBucket: async ({ periodKind }) => {
      calls.push(['latestBucket', periodKind]);
      return periodKind === 'daily' ? bucket({ limitCount: 40 }) : bucket({ periodKind, completedCount: 99, limitCount: 600 });
    },
    getBucket: async (key) => {
      calls.push(['getBucket', key.periodKind, key.periodStart]);
      return bucket({ periodKind: 'monthly', periodStart: anchor, periodEnd: windowEnd, completedCount: 4, limitCount: 600 });
    },
  };
  const { routes } = harness({
    context: {
      kind: 'verified',
      user: { id: 'user-1' },
      subscription: { started_at: new Date(anchor).toISOString() },
      entitlement: { limits: { ...LIMITS, monthlyChecks: 600, dailyChecks: 40 } },
    },
    selection: { mode: 'durable', persistence: { quota: quotas } },
  });

  const result = await routes.GET();
  const usage = result.body.usage;
  assert.equal(usage.allowance.kind, 'monthly');
  assert.equal(usage.allowance.usage.used, 4, "the anchored window has its own counter");
  assert.equal(usage.allowance.usage.resetsAt, new Date(windowEnd).toISOString(), 'the reset date is the anchor date next month');
  assert.deepEqual(calls.filter(call => call[0] === 'getBucket'), [['getBucket', 'monthly', anchor]]);
  assert.equal(calls.some(call => call[0] === 'latestBucket' && call[1] === 'monthly'), false,
    'a stale calendar-month bucket must never be read for an anchored plan');
});

test('usage route: an anchored plan with no bucket yet still shows the reset date', async () => {
  const now = new Date(NOW);
  const anchor = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 5, 13, 58);
  const windowEnd = allowanceWindow.addMonthsClamped(anchor, 1);
  const { routes } = harness({
    context: {
      kind: 'verified',
      user: { id: 'user-1' },
      subscription: { started_at: new Date(anchor).toISOString() },
      entitlement: { limits: { ...LIMITS, monthlyChecks: 600, dailyChecks: 40 } },
    },
    selection: {
      mode: 'durable',
      persistence: {
        quota: {
          latestBucket: async ({ periodKind }) => (periodKind === 'daily' ? bucket({ limitCount: 40 }) : null),
          getBucket: async () => null,
        },
      },
    },
  });

  const usage = (await routes.GET()).body.usage;
  assert.equal(usage.allowance.usage.used, 0);
  assert.equal(usage.allowance.usage.limit, 600);
  assert.equal(usage.allowance.usage.resetsAt, new Date(windowEnd).toISOString());
});
