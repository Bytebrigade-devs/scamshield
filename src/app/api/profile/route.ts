import { NextResponse } from "next/server";
import { cleanProfileName } from "@/lib/auth-profile";
import { verifiedUser } from "@/lib/subscription-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

const unavailable = () => response({ error: "Your profile could not be read. Try again." }, 502);

type ProfileRow = {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  created_at: string | null;
};

function toProfile(row: ProfileRow) {
  const firstName = row.first_name ?? "";
  const lastName = row.last_name ?? "";
  return {
    userId: row.user_id,
    firstName,
    lastName,
    displayName: [firstName, lastName].filter(Boolean).join(" "),
    createdAt: row.created_at,
  };
}

/**
 * `GET /api/profile` — the signed-in caller's own `public.profiles` row.
 *
 * This is the read path `public.profiles` did not have: the table is written at signup and by
 * `POST /api/auth/ensure-profile`, but until now nothing read it, so `profiles_own_select` was only *declared*.
 *
 * The client is built by `verifiedUser` from the **anon key plus the caller's own bearer token**, so PostgREST
 * evaluates the policy as `authenticated`. The service role is deliberately not used here: it bypasses RLS, and a
 * read that bypasses the policy proves nothing about it.
 *
 * The query carries **no `user_id` filter** on purpose. A filter would scope the rows in the application and hide a
 * broken or missing policy behind it; without one, the policy is what decides which rows arrive. The token's user is
 * then compared against the row, so:
 *   - one matching row  → shown;
 *   - zero rows         → `200 {profile: null}` — the page says no name is saved, and ensure-profile adds it on the
 *                         next login;
 *   - more than one row → PostgREST refuses the single-object read (`PGRST116`) and this answers 502;
 *   - another user's row → 502 as well.
 * Both of the last two mean the policy is not doing its job, so this fails closed rather than showing a name it
 * cannot vouch for. Nothing here writes, and no body is accepted.
 */
export async function GET(request: Request) {
  let auth: Awaited<ReturnType<typeof verifiedUser>>;
  try {
    auth = await verifiedUser(request);
  } catch {
    return response({ error: "Account service is not configured on this server." }, 503);
  }
  if (!auth) return response({ error: "Sign in required." }, 401);

  const { data, error } = await auth.db
    .from("profiles")
    .select("user_id, first_name, last_name, created_at")
    .maybeSingle<ProfileRow>();

  if (error) return unavailable();
  if (!data) return response({ profile: null });
  if (data.user_id !== auth.user.id) return unavailable();

  return response({ profile: toProfile(data) });
}

/**
 * `PATCH /api/profile` — the caller renames themselves.
 *
 * This is the one write on the account page a person owns. It runs with the caller's own token, so
 * `profiles_own_update` (`using (user_id = auth.uid())`) is the thing that decides whether the write is allowed —
 * the `.eq("user_id", auth.user.id)` below is the subject, not the security boundary.
 *
 * `upsert` rather than `update`: an account that never supplied a name has **no row** (ensure-profile writes nothing
 * for it), and "I typed my name" should create the row instead of failing with "not found". The insert half is
 * governed by `profiles_own_insert`, whose `with check` is the same predicate.
 *
 * Names are cleaned the same way ensure-profile cleans them (`cleanProfileName`: control/zero-width stripped,
 * whitespace collapsed, capped at 100, trimmed) so this route cannot store a value the table's own checks reject.
 * Both fields blank is refused — that would replace a name with nothing and leave a meaningless row.
 */
export async function PATCH(request: Request) {
  let auth: Awaited<ReturnType<typeof verifiedUser>>;
  try {
    auth = await verifiedUser(request);
  } catch {
    return response({ error: "Account service is not configured on this server." }, 503);
  }
  if (!auth) return response({ error: "Sign in required." }, 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return response({ error: "Send the name fields as JSON." }, 400);
  }

  const fields = (body ?? {}) as Record<string, unknown>;
  const firstName = cleanProfileName(fields.firstName);
  const lastName = cleanProfileName(fields.lastName);
  if (firstName.length === 0 && lastName.length === 0) {
    return response({ error: "Enter a first or last name." }, 400);
  }

  const { data, error } = await auth.db
    .from("profiles")
    .upsert({ user_id: auth.user.id, first_name: firstName, last_name: lastName }, { onConflict: "user_id" })
    .select("user_id, first_name, last_name, created_at")
    .maybeSingle<ProfileRow>();

  if (error || !data || data.user_id !== auth.user.id) {
    return response({ error: "Your name could not be saved. Try again." }, 502);
  }

  return response({ profile: toProfile(data) });
}

export function POST() {
  return response({ error: "Use GET." }, 405);
}
