#!/usr/bin/env node
/**
 * Live RLS observation for `public.profiles` — the two-account sitting, automated.
 *
 * WHY THIS EXISTS
 * The last thing M4 cannot claim from a screenshot is that `profiles_own_select` and
 * `profiles_own_insert` actually work: every catalogue grid is read by `postgres`, which bypasses
 * RLS. The observation needs two real sessions, and the manual version (open a browser profile, log
 * in twice, read only its own row, refuse a foreign insert, screenshot everything) takes ten minutes
 * and is easy to get wrong — the SQL editor "passes" the insert check no matter what, because it runs
 * as `postgres`. This script performs exactly the same five checks over the REST API as the two
 * signed-in users, prints a pass/fail line each, and writes a JSON record.
 *
 * WHAT IT DOES NOT DO
 * It does not create accounts (that needs the service-role key, which this project keeps off the
 * developer machine) and it does not print tokens, passwords or e-mail addresses. Account B is
 * created once in the dashboard — Authentication → Users → Add user, "Auto Confirm User" on.
 *
 * USAGE
 *   node scripts/check-profile-rls.cjs \
 *     --a-email you@example.com --a-password '…' \
 *     --b-email b-test@example.com --b-password '…' \
 *     [--out evidence/profile-rls.json]
 *
 * URL and anon key come from NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY (or
 * --url / --anon-key). Credentials can also come from RLS_A_EMAIL / RLS_A_PASSWORD /
 * RLS_B_EMAIL / RLS_B_PASSWORD, so nothing secret lands in shell history.
 *
 * The checks, and what each one proves:
 *   1. A reads exactly A's row            → the select policy scopes by account, not by request
 *   2. B reads exactly B's row            → …and it is not A-specific
 *   3. B asking for A's row gets none     → no parameter makes the policy return someone else
 *   4. B inserting a row for A is refused → the insert policy's WITH CHECK is real (42501)
 *   5. an anonymous key reads no rows     → the table is not handed to `anon`
 */

"use strict";

const USAGE = `Usage: node scripts/check-profile-rls.cjs --a-email <email> --a-password <password> --b-email <email> --b-password <password> [--url <supabase-url>] [--anon-key <key>] [--out <file>]`;

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (!flag.startsWith("--")) continue;
    const name = flag.slice(2);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      options[name] = true;
      continue;
    }
    options[name] = value;
    index += 1;
  }
  return options;
}

function resolveConfig(argv, env = process.env) {
  const args = parseArgs(argv);
  const url = (args.url ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
  const anonKey = args["anon-key"] ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const accounts = {
    a: { email: args["a-email"] ?? env.RLS_A_EMAIL ?? "", password: args["a-password"] ?? env.RLS_A_PASSWORD ?? "" },
    b: { email: args["b-email"] ?? env.RLS_B_EMAIL ?? "", password: args["b-password"] ?? env.RLS_B_PASSWORD ?? "" },
  };
  const problems = [];
  if (url.length === 0) problems.push("no Supabase URL (--url or NEXT_PUBLIC_SUPABASE_URL)");
  if (anonKey.length === 0) problems.push("no anon key (--anon-key or NEXT_PUBLIC_SUPABASE_ANON_KEY)");
  for (const [label, account] of Object.entries(accounts)) {
    if (account.email.length === 0) problems.push(`no ${label} e-mail (--${label}-email or RLS_${label.toUpperCase()}_EMAIL)`);
    if (account.password.length === 0) problems.push(`no ${label} password (--${label}-password or RLS_${label.toUpperCase()}_PASSWORD)`);
  }
  return { url, anonKey, accounts, out: typeof args.out === "string" ? args.out : null, problems };
}

/** Transport: exactly the two endpoints the app itself uses (GoTrue for sign-in, PostgREST for rows). */
function createClient({ url, anonKey, fetchImpl = fetch }) {
  async function call(path, token, init = {}) {
    const headers = {
      apikey: anonKey,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    };
    const response = await fetchImpl(`${url}${path}`, { ...init, headers });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return { status: response.status, body };
  }

  return {
    async signIn({ email, password }) {
      const result = await call("/auth/v1/token?grant_type=password", null, {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      if (result.status !== 200 || typeof result.body?.access_token !== "string") {
        const reason = result.body?.error_description ?? result.body?.msg ?? result.body?.error ?? "unknown error";
        throw new Error(`sign-in failed (${result.status}): ${reason}`);
      }
      return { token: result.body.access_token, userId: result.body.user?.id ?? null };
    },
    /** The caller's own rows, exactly as `GET /api/profile` asks for them. */
    readOwn(token, filter = "") {
      return call(`/rest/v1/profiles?select=user_id,first_name,last_name,created_at${filter}`, token);
    },
    /** A row for someone else. This must be refused by the policy, not by the client. */
    insertRow(token, row) {
      return call("/rest/v1/profiles", token, {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(row),
      });
    },
    /** Give the caller their own row so check 2 has something to read (allowed by the policy). */
    upsertOwnRow(token, row) {
      return call("/rest/v1/profiles?on_conflict=user_id", token, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(row),
      });
    },
    /** Anonymous read with the public key only — the browser carries no other credential. */
    readAnonymous() {
      return call("/rest/v1/profiles?select=user_id,first_name,last_name", null);
    },
  };
}

const rowsOf = (result) => (Array.isArray(result.body) ? result.body : []);

function check(name, ok, detail) {
  return { name, ok: Boolean(ok), detail };
}

/**
 * Turn the observed answers into named checks. Pure, so `scripts/test-profile-rls.cjs` can pin both
 * the passing shape and the "policy is broken" shapes without a network or a database.
 */
function evaluate({ aId, bId, aRead, bRead, aRowAsB, foreignInsert, anonymousRead }) {
  const aRows = rowsOf(aRead);
  const bRows = rowsOf(bRead);
  const leakedRows = rowsOf(aRowAsB);
  const anonRows = rowsOf(anonymousRead);

  return [
    check(
      "A reads exactly A's row",
      aRead.status === 200 && aRows.length === 1 && aRows[0]?.user_id === aId,
      `${aRead.status}, ${aRows.length} row(s)${aRows[0] ? `, first is ${aRows[0].user_id === aId ? "A" : "not A"}` : ""}`,
    ),
    check(
      "B reads exactly B's row",
      bRead.status === 200 && bRows.length === 1 && bRows[0]?.user_id === bId,
      `${bRead.status}, ${bRows.length} row(s)${bRows[0] ? `, first is ${bRows[0].user_id === bId ? "B" : "not B"}` : ""}`,
    ),
    check(
      "B asking for A's row gets none",
      aRowAsB.status === 200 && leakedRows.length === 0,
      `${aRowAsB.status}, ${leakedRows.length} row(s) — the policy must scope by caller, not by filter`,
    ),
    check(
      "B inserting a row for A is refused",
      (foreignInsert.status === 403 || foreignInsert.status === 401) &&
        /42501|row-level security|permission denied/i.test(JSON.stringify(foreignInsert.body ?? {})),
      `${foreignInsert.status} ${JSON.stringify(foreignInsert.body ?? {}).slice(0, 120)}`,
    ),
    check(
      "the anonymous key reads no rows",
      anonRows.length === 0 && (anonymousRead.status === 200 || anonymousRead.status === 401 || anonymousRead.status === 403),
      `${anonymousRead.status}, ${anonRows.length} row(s)`,
    ),
  ];
}

/** Run all five checks against the live project. Throws only when a credential is wrong. */
async function run({ url, anonKey, accounts, fetchImpl = fetch }) {
  const client = createClient({ url, anonKey, fetchImpl });
  const a = await client.signIn(accounts.a);
  const b = await client.signIn(accounts.b);
  if (a.userId === null || b.userId === null) throw new Error("sign-in returned no user id");
  if (a.userId === b.userId) throw new Error("both logins resolved to the same account — the sitting needs two");

  // B gets a row of its own first (an account created in the dashboard has no names, so no row).
  await client.upsertOwnRow(b.token, { user_id: b.userId, first_name: "Test", last_name: "B" });

  const [aRead, bRead, aRowAsB, foreignInsert, anonymousRead] = [
    await client.readOwn(a.token),
    await client.readOwn(b.token),
    await client.readOwn(b.token, `&user_id=eq.${encodeURIComponent(a.userId)}`),
    await client.insertRow(b.token, { user_id: a.userId, first_name: "x", last_name: "y" }),
    await client.readAnonymous(),
  ];

  return { aId: a.userId, bId: b.userId, checks: evaluate({ aId: a.userId, bId: b.userId, aRead, bRead, aRowAsB, foreignInsert, anonymousRead }) };
}

async function main() {
  const config = resolveConfig(process.argv.slice(2));
  if (config.problems.length > 0) {
    for (const problem of config.problems) console.error(`  ! ${problem}`);
    console.error(`\n${USAGE}\n`);
    process.exit(2);
  }

  let outcome;
  try {
    outcome = await run(config);
  } catch (error) {
    // A transport failure says "fetch failed" and nothing else, which is useless when the cause is a
    // typo in the URL or a network that blocks the project — name the underlying code when there is one.
    const cause = error !== null && typeof error === "object" && "cause" in error ? error.cause : null;
    const code = cause !== null && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
    console.error(`\n  ${error instanceof Error ? error.message : String(error)}${code ? ` (${code})` : ""}\n`);
    process.exit(2);
  }

  console.log(`\n  public.profiles RLS — ${config.url}\n`);
  for (const entry of outcome.checks) {
    console.log(`  ${entry.ok ? "PASS" : "FAIL"}  ${entry.name}  (${entry.detail})`);
  }
  const failed = outcome.checks.filter((entry) => !entry.ok);
  console.log(`\n  ${outcome.checks.length - failed.length}/${outcome.checks.length} checks passed\n`);

  if (config.out) {
    const record = {
      checkedAt: new Date().toISOString(),
      projectUrl: config.url,
      accountA: outcome.aId,
      accountB: outcome.bId,
      checks: outcome.checks,
    };
    const { writeFileSync, mkdirSync } = require("node:fs");
    const { dirname } = require("node:path");
    mkdirSync(dirname(config.out), { recursive: true });
    writeFileSync(config.out, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    console.log(`  record written: ${config.out}\n`);
  }

  process.exit(failed.length === 0 ? 0 : 1);
}

module.exports = { evaluate, run, resolveConfig, parseArgs, USAGE };

if (require.main === module) {
  main();
}
