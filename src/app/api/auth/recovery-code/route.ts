import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { authReplyTo, mailChannel, sendAuthMail } from "@/lib/auth-mail";
import { recoveryEmail } from "@/lib/auth-email-templates";
import { otpExpiryLabel, otpExpirySeconds } from "@/lib/auth-otp-expiry";
import { DeliveryThrottled, createBudgetedLimiter, issueRecoveryCode } from "@/lib/recovery-code";
import { displayName } from "@/lib/auth-profile";
import { OTP_MAX_LENGTH, OTP_MIN_LENGTH } from "@/lib/otp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * `POST /api/auth/recovery-code` — issue a password-reset code by email.
 *
 * The code is produced by Supabase's service-role admin API and delivered through Resend, so it
 * does not depend on the project's SMTP configuration. The response is identical for a known and
 * an unknown address, and never contains the code. See src/lib/recovery-code.ts for the rules.
 *
 * Unauthenticated by necessity (this is account recovery); abuse is bounded by the per-address and
 * per-caller limiter below. The budget is in memory per process, so N warm instances give N × the
 * budget; the caller key reads the left-most `x-forwarded-for` entry and is a backstop, not a
 * control. The per-address budget is the real anti-abuse bound. No same-origin check is needed:
 * these routes take a JSON body, which a cross-site page cannot send without a CORS preflight this
 * server never grants.
 */
const limiter = createBudgetedLimiter({ windowMs: 10 * 60_000, addressMax: 3, callerMax: 20 });

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * The account's display name (first + last) for the greeting. Best effort by design: any failure —
 * no row, a select error, an unexpected shape — returns "" and the caller falls back to the
 * account metadata or to "Hi there,". A greeting must never be able to cost somebody their password
 * reset.
 */
async function profileName(
  admin: ReturnType<typeof adminClient>,
  userId: unknown,
): Promise<string> {
  if (!admin || typeof userId !== "string" || userId.length === 0) return "";
  try {
    const { data, error } = await admin
      .from("profiles")
      .select("first_name, last_name")
      .eq("user_id", userId)
      .maybeSingle<{ first_name: string | null; last_name: string | null }>();
    if (error || !data) return "";
    return displayName(data.first_name, data.last_name);
  } catch {
    return "";
  }
}

export async function POST(req: NextRequest) {
  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const supplied = (body as { email?: unknown } | null)?.email;
  const email = typeof supplied === "string" ? supplied.trim().toLowerCase() : "";
  if (email.length === 0 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return response({ error: "Enter the email address of your account." }, 400);
  }

  const channel = mailChannel();
  const admin = adminClient();
  // Caller identity comes from the connection, never from the request body.
  const caller = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "direct";

  // Captured while the code is generated, used when the mail is built. A name that cannot be read
  // leaves "" and the greeting falls back — it must never fail the reset.
  let greetingName = "";
  const outcome = await issueRecoveryCode(
    email,
    {
      mailConfigured: channel !== null && admin !== null,
      generateCode: async (address) => {
        const { data, error } = await admin!.auth.admin.generateLink({ type: "recovery", email: address });
        if (error) {
          // GoTrue answers 404 `user_not_found` for an address with no account (verified live on
          // 28 November 2026) and creates nothing, so that case stays indistinguishable from a
          // send. Every other failure — 5xx, a bad key, a network error — must not be reported as
          // "sent": throw, so the caller answers 502 instead of implying an email went out.
          if ((error as { status?: number }).status === 404) return null;
          throw new Error("recovery-code-unavailable");
        }
        // The SDK nests the code under `properties`; the flat REST shape is accepted too. The length
        // is a project setting — this project issues 8 digits, the Supabase default is 6 — so it is
        // never pinned to one value (verified against the live project, 21 November 2026).
        const otp = data?.properties?.email_otp ?? (data as { email_otp?: unknown } | null)?.email_otp;
        const shape = new RegExp(`^\\d{${OTP_MIN_LENGTH},${OTP_MAX_LENGTH}}$`);
        if (typeof otp !== "string" || !shape.test(otp)) throw new Error("recovery-code-unavailable");
        // The account exists at this point (GoTrue answered with a code), so the profile read is
        // scoped to a real user id and cannot be used to probe for addresses. A missing row falls
        // back to the metadata written at signup; an account with neither keeps "Hi there,".
        const user = data?.user as { id?: unknown; user_metadata?: unknown } | undefined;
        greetingName = await profileName(admin, user?.id);
        if (greetingName.length === 0) {
          const metadata = (user?.user_metadata ?? {}) as { first_name?: unknown; last_name?: unknown };
          greetingName = displayName(metadata.first_name, metadata.last_name);
        }
        return otp;
      },
      sendCode: async (address, code) => {
        const mail = recoveryEmail(code, otpExpiryLabel(), greetingName);
        const result = await sendAuthMail(channel!, {
          to: address,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          flow: "recovery",
          replyTo: authReplyTo(),
        });
        // A provider throttle is not a permanent failure: say "wait", do not say "try again now".
        if (result.kind === "failed" && result.status === 429) {
          throw new DeliveryThrottled(result.retryAfterSeconds ?? 60);
        }
        return result.kind !== "failed";
      },
    },
    limiter,
    { email, caller },
  );

  switch (outcome.kind) {
    case "sent":
      // `devChannel` can only appear outside a production build; it tells the UI where to look.
      // `expiresInSeconds` is the window the email itself states, so the countdown cannot drift
      // from the project setting. It is not a secret: the token is what grants access, not the
      // length of its life.
      return response({
        ok: true,
        expiresInSeconds: otpExpirySeconds(),
        ...(channel?.kind === "outbox" ? { devChannel: "outbox" } : {}),
      });
    case "rate-limited": {
      const minutes = Math.max(1, Math.round(outcome.retryAfterSeconds / 60));
      return response(
        {
          error: `Too many reset requests. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`,
          retryAfterSeconds: outcome.retryAfterSeconds,
        },
        429,
      );
    }
    case "delivery-throttled": {
      const minutes = Math.max(1, Math.round(outcome.retryAfterSeconds / 60));
      return response(
        {
          error: `The email service is busy right now. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`,
          retryAfterSeconds: outcome.retryAfterSeconds,
        },
        429,
      );
    }
    case "mail-not-configured":
      return response(
        {
          error: "Email delivery is not configured on this server. Set RESEND_API_KEY and AUTH_EMAIL_FROM - or, for local development only, AUTH_MAIL_DRIVER=outbox - then restart the server.",
        },
        503,
      );
    default:
      return response({ error: "The reset code could not be issued. Try again." }, 502);
  }
}

export function GET() {
  return response({ error: "Use POST to request a password reset code." }, 405);
}
