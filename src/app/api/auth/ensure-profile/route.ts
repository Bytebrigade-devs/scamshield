import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { ensureProfile } from "@/lib/auth-profile";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * `POST /api/auth/ensure-profile` — create the signed-in caller's `public.profiles` row if it is missing.
 *
 * The screen calls this once after a successful login. It exists because signup writes the row only on the app's own
 * route: the client-side `signUp` fallback has no session at that moment, so its insert is refused by
 * `profiles_own_insert`, and accounts created before the name fields existed have no row at all. Running here — when
 * there is a verified session — covers every one of those cases in a single place.
 *
 * What it deliberately does NOT do: touch the request body, accept a subject from the caller, or overwrite an existing
 * row. The subject is the token's user; the name is that account's own metadata; `ON CONFLICT DO NOTHING` keeps any
 * later edit intact. No rate limiter: the caller must hold a valid token, the work is one indexed read plus one
 * conditional insert, and repeating it changes nothing.
 */
function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function POST(req: NextRequest) {
  const header = req.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (token.length === 0) return response({ error: "Sign in required." }, 401);

  const admin = adminClient();
  if (!admin) return response({ error: "Account service is not configured on this server." }, 503);

  const outcome = await ensureProfile(
    {
      async userFromToken(value) {
        const { data, error } = await admin.auth.getUser(value);
        if (error || !data.user) return null;
        const metadata = (data.user.user_metadata ?? {}) as Record<string, unknown>;
        return { id: data.user.id, metadata };
      },
      async insertIfAbsent(row) {
        // `ignoreDuplicates` is ON CONFLICT DO NOTHING: an existing row — edited or not — is never overwritten.
        const { error } = await admin
          .from("profiles")
          .upsert(row, { onConflict: "user_id", ignoreDuplicates: true });
        return !error;
      },
    },
    token,
  );

  switch (outcome) {
    case "created":
    case "existing":
      return response({ ok: true });
    case "no-names":
      // Nothing to store: the account never supplied a name. Not an error, and not a row of empty strings.
      return response({ ok: true, profile: null });
    case "no-session":
      return response({ error: "Sign in required." }, 401);
    default:
      return response({ error: "The profile could not be prepared. Try again." }, 502);
  }
}

export function GET() {
  return response({ error: "Use POST after signing in." }, 405);
}
