"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DEMO_MODE } from "@/lib/m2-mode";
import { getSupabase } from "@/lib/supabase";
import { demoSignIn } from "@/lib/demo-store";
import { authPath } from "@/lib/checkout-path";
import { formatOtpExpiry, isUnconfirmedEmailError } from "@/lib/otp";
import { EXISTING_ACCOUNT_MESSAGE, isExistingAccountResponse, isExistingAccountSignUp } from "@/lib/auth-signup";

/**
 * Best-effort profile-row creation after a successful login (`POST /api/auth/ensure-profile`).
 * The route derives the subject from the token and the name from the account's own metadata, and inserts only when the
 * row is missing — so calling it on every login is safe, and a failure simply means the next login tries again.
 */
async function ensureProfileRow(token: string | null | undefined): Promise<void> {
  if (typeof token !== "string" || token.length === 0) return;
  try {
    await fetch("/api/auth/ensure-profile", {
      method: "POST",
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    /* A missing profile row is not worth failing a login over. */
  }
}

/**
 * Consume any valid Module 1 onboarding handoff (`scamshield.m1.handoff.v1`) after login/signup
 * and persist the interest/referral server-side without blocking authentication.
 */
async function syncOnboardingHandoff(token: string | null | undefined): Promise<void> {
  if (typeof token !== "string" || token.length === 0 || typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem("scamshield.m1.handoff.v1");
    if (!raw) return;
    const parsed = JSON.parse(raw) as { expiresAt?: unknown } | null;
    if (!parsed || typeof parsed.expiresAt !== "number" || parsed.expiresAt <= Date.now()) {
      localStorage.removeItem("scamshield.m1.handoff.v1");
      return;
    }
    const res = await fetch("/api/m1/preferences", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: raw,
    });
    if (res.ok || res.status === 400) {
      localStorage.removeItem("scamshield.m1.handoff.v1");
    }
  } catch {
    /* Never block signup or login if handoff storage/sync is unavailable. */
  }
}
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Alert, Card } from "@/components/ui/Card";
import { ShieldIcon } from "@/components/ui/icons";

export default function AuthForm({ mode, next = null, fromChecker = false }: { mode: "signup" | "login"; next?: string | null; fromChecker?: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Set when the address already has an account. Both signup paths land here — the route's 409 and
  // Supabase's obfuscated duplicate-success — so the notice and its links cannot drift apart.
  const [existingAccount, setExistingAccount] = useState(false);
  const [firstNameError, setFirstNameError] = useState<string | null>(null);
  const [lastNameError, setLastNameError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Signup is verified by an emailed confirmation link; only password reset uses a code
  // (owner decision, 21 November 2026). `confirmEmail` enables the resend action for an account
  // that was created but not confirmed yet.
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  // Clearing the visible password field must not break "Resend confirmation email": Supabase's
  // signup link generation requires the password, so the typed value is kept here until the screen
  // is left. It is no more exposed than the input it came from — the value was already POSTed to
  // this app's own route.
  const passwordRef = useRef("");

  async function resendConfirmation(address: string, currentPassword: string) {
    setResending(true);
    setError(null);
    try {
      const register = await fetch("/api/auth/confirmation-link", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: address, resend: true, password: currentPassword }),
      });
      const payload = (await register.json().catch(() => null)) as
        { error?: string; expiresInSeconds?: number } | null;
      let seconds: number | null = null;
      // 502 means M2 tried its own sender and failed. For a resend the account still exists and is
      // unconfirmed, so Supabase's resend can deliver through the project's mailer — the same
      // recovery path as a 503 "not configured" answer.
      if (register.status === 502 || register.status === 503) {
        const { error: resendError } = await getSupabase().auth.resend({ type: "signup", email: address });
        if (resendError) throw resendError;
      } else if (!register.ok) {
        throw new Error(payload?.error || "The confirmation email could not be sent.");
      } else if (typeof payload?.expiresInSeconds === "number" && payload.expiresInSeconds > 0) {
        seconds = payload.expiresInSeconds;
      }
      const window = seconds === null ? "" : ` It expires in ${formatOtpExpiry(seconds)}.`;
      setInfo(`A new confirmation link was sent to ${address}.${window}`);
    } catch (e) { setError(e instanceof Error ? e.message : "The confirmation email could not be sent."); }
    finally { setResending(false); }
  }

  /** One place for the "we emailed you" state, so the window and the copy cannot drift apart. */
  function awaitConfirmation(address: string, seconds: number | null) {
    setPassword("");
    setConfirmEmail(address);
    const window = seconds === null ? "" : ` It expires in ${formatOtpExpiry(seconds)}.`;
    setInfo(`Check your email for the confirmation link.${window} Then log in.`);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setExistingAccount(false);
    setFirstNameError(null);
    setLastNameError(null);
    setPasswordError(null);
    setInfo(null);
    const missingFirst = mode === "signup" && !firstName.trim();
    const missingLast = mode === "signup" && !lastName.trim();
    if (missingFirst || missingLast) {
      setFirstNameError(missingFirst ? "Enter your first name." : null);
      setLastNameError(missingLast ? "Enter your last name." : null);
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setPasswordError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      const destination = next ?? (mode === "signup" ? "/pricing" : "/account/subscription");
      if (DEMO_MODE) {
        demoSignIn(email, mode === "signup");
        setPassword("");
        router.push(destination);
        return;
      }
      const auth = getSupabase().auth;
      if (mode === "signup") {
        // M2 sends the verification link through the project's configured sender (Resend). When no
        // sender is configured the route answers 503 and Supabase's own confirmation mail is used.
        const register = await fetch("/api/auth/confirmation-link", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, firstName: firstName.trim(), lastName: lastName.trim() }),
        });
        if (register.status !== 502 && register.status !== 503) {
          const payload = (await register.json().catch(() => null)) as
            { error?: string; expiresInSeconds?: number } | null;
          // 409 means the address is taken. Say so, with a way forward, instead of a bare sentence.
          if (isExistingAccountResponse(register.status, payload)) {
            setExistingAccount(true);
            return;
          }
          if (!register.ok) throw new Error(payload?.error || "The account could not be created.");
          awaitConfirmation(
            email.trim(),
            typeof payload?.expiresInSeconds === "number" && payload.expiresInSeconds > 0
              ? payload.expiresInSeconds
              : null,
          );
          return;
        }
        // 502 means M2 created the account, then its own sender refused or failed, and the route
        // deleted it again. 503 means no sender is configured. In both cases Supabase's signUp can
        // create the account and deliver the confirmation through the project's mailer, so a
        // misconfigured Resend sender does not dead-end signup.
        const { data, error: signUpError } = await auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin + "/account/subscription",
            data: { first_name: firstName.trim(), last_name: lastName.trim() },
          },
        });
        if (signUpError) throw signUpError;
        // Supabase answers a duplicate signup with an obfuscated success: a user object whose
        // `identities` array is empty, and no mail. Without this check the screen told the person to
        // look in an inbox where nothing was sent, and wrote a profile row for an account that is not
        // theirs to write.
        if (isExistingAccountSignUp(data)) {
          setExistingAccount(true);
          return;
        }
        if (data.user) {
          // This branch exists because the app's own route was unavailable, so the row has to be
          // written from the browser. The table's `profiles_own_insert` policy allows exactly this
          // row (`user_id = auth.uid()`), and its checks reject a bad value. A failure here must
          // not fail the signup — the name is already in the account's metadata.
          await getSupabase()
            .from("profiles")
            .upsert(
              { user_id: data.user.id, first_name: firstName.trim(), last_name: lastName.trim() },
              { onConflict: "user_id" },
            );
        }
        if (!data.session) {
          // Confirmation is required: the emailed link activates the account. Supabase's own mailer
          // delivered this one, so the window is the project setting and is not reported here.
          awaitConfirmation(email.trim(), null);
          return;
        }
        await syncOnboardingHandoff(data.session.access_token);
      } else {
        const { data: signedIn, error: signInError } = await auth.signInWithPassword({ email, password });
        if (signInError) {
          if (isUnconfirmedEmailError(signInError)) {
            setConfirmEmail(email.trim());
            setInfo("This account is not confirmed yet. Use the link we emailed you, or send it again below.");
            return;
          }
          throw signInError;
        }
        // Now that there is a session, make sure the account has its profile row. Signup writes it on the app's own
        // route, but the `signUp` fallback and every account created before the name fields have no row — this one
        // place covers all of them, and never blocks the login.
        await Promise.all([
          ensureProfileRow(signedIn.session?.access_token),
          syncOnboardingHandoff(signedIn.session?.access_token),
        ]);
      }
      setPassword("");
      router.push(destination);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to connect. Please retry."); }
    finally { setBusy(false); }
  }

  const isSignup = mode === "signup";
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <Link href="/" className="mb-6 inline-flex items-center gap-2 self-center text-lg font-bold text-brand">
        <ShieldIcon className="text-primary" /> ScamShield
      </Link>
      <Card className="p-8">
        <h1 className="text-[28px] font-bold leading-tight">
          {isSignup ? "Create your account" : "Welcome back"}
        </h1>
        <p className="mt-1 text-muted">
          {isSignup ? "Start protecting your digital life in a minute." : "Log in to manage your plan."}
        </p>
        {/* The checker sends a visitor here and returns them afterwards (29 Nov 2026), so this page
            says why they arrived: the checker needs an account, and nothing is checked without one. */}
        {fromChecker && !isSignup && (
          <p className="mt-2 text-sm text-muted">
            Sign in to use the scam checker. Nothing you type is sent anywhere until a check is submitted.
          </p>
        )}
        {DEMO_MODE && <p className="mt-3 text-sm text-muted">Frontend demo: use any email and a dummy password. Nothing is authenticated or sent to a server.</p>}
        <form onSubmit={submit} className="mt-6 space-y-4">
          {isSignup && <>
            <Field
              label="First name" name="firstName" required autoComplete="given-name" maxLength={100}
              error={firstNameError}
              value={firstName} onChange={(e) => setFirstName(e.target.value)}
            />
            <Field
              label="Last name" name="lastName" required autoComplete="family-name" maxLength={100}
              error={lastNameError}
              value={lastName} onChange={(e) => setLastName(e.target.value)}
            />
          </>}
          <Field
            label="Email" type="email" required autoComplete="email" placeholder="you@example.com"
            value={email} onChange={(e) => setEmail(e.target.value)}
          />
          <Field
            label="Password" type="password" required minLength={isSignup ? 8 : undefined}
            autoComplete={isSignup ? "new-password" : "current-password"}
            hint={isSignup ? "At least 8 characters." : undefined}
            error={passwordError}
            value={password} onChange={(e) => { setPassword(e.target.value); passwordRef.current = e.target.value; }}
          />
          {!isSignup && <Link href="/forgot-password" className="link inline-block text-sm">Forgot password?</Link>}
          {DEMO_MODE && !isSignup && <Button variant="secondary" block onClick={() => { demoSignIn("demo@scamshield.test"); router.push("/account/subscription"); }}>Use demo account</Button>}
          {error && <Alert tone="danger">{error}</Alert>}
          {existingAccount && (
            <Alert tone="danger">
              {EXISTING_ACCOUNT_MESSAGE}{" "}
              <Link href="/login" className="link">Log in</Link>
              {" · "}
              <Link href="/forgot-password" className="link">Forgot password?</Link>
            </Alert>
          )}
          {info && <Alert tone="success">{info}</Alert>}
          <Button
            type="submit" block size="lg" loading={busy}
            loadingLabel={isSignup ? "Creating account…" : "Logging in…"}
          >
            {isSignup ? "Sign up" : "Log in"}
          </Button>
          {confirmEmail && !DEMO_MODE && (
            <Button
              variant="secondary" block disabled={busy} loading={resending} loadingLabel="Sending…"
              onClick={() => void resendConfirmation(confirmEmail, passwordRef.current)}
            >
              Resend confirmation email
            </Button>
          )}
        </form>
      </Card>
      <p className="mt-6 text-center text-sm text-muted">
        {isSignup ? "Already have an account? " : "No account yet? "}
        <Link className="link" href={authPath(isSignup ? "login" : "signup", next)}>
          {isSignup ? "Log in" : "Sign up"}
        </Link>
      </p>
    </main>
  );
}
