"use client";

/**
 * M4 checker — the two refusals are redirects, not a wall.
 *
 * Owner instruction (29 Nov 2026): a visitor who is not signed in, or who has no active plan, must not be shown the
 * checker at all — send them to sign-in or to the plans page. The checker therefore never renders its editor for
 * them; this component is the short-lived state that navigates.
 *
 * Why client-side, honestly: the session lives in the browser's Supabase storage, so the server rendering `/checker`
 * cannot know whether a caller is signed in. The screen asks the server (`GET /api/history`, `GET /api/subscription`)
 * and redirects on its answer — which means the refusal is still the server's decision, not a client guess.
 *
 * The link is always rendered beside the redirect: if client-side navigation fails (a script error, a blocked
 * router), the visitor still has a way forward instead of a blank page. Nothing is stored and no message text is
 * carried across the redirect.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function Redirecting({ href, label }: { href: string; label: string }) {
  const router = useRouter();

  useEffect(() => {
    router.replace(href);
  }, [href, router]);

  return (
    <div className="card" role="status">
      <h1 className="card__title">Taking you to {label}</h1>
      <p className="card__helper">
        The checker runs under your own account and plan, so this page needs {label} first. Nothing you type is sent
        anywhere until a check is submitted.
      </p>
      <p>
        <a className="button button--primary" href={href}>
          Continue to {label}
        </a>
      </p>
    </div>
  );
}
