"use client";

/**
 * View switch. The three screens are replaced wholesale — the same behaviour the vanilla renderer
 * had — so each one owns its own focus, scroll and measurement lifecycle.
 *
 * The two refusals redirect instead of showing the checker (owner instruction, 29 Nov 2026): a
 * visitor without a session goes to `/login` (and comes back here), and a signed-in caller without
 * an active plan goes to `/pricing`. Both answers come from the server — `GET /api/history` for the
 * session and `GET /api/subscription` for the plan — so a probe still in flight keeps the editor
 * rather than bouncing a paying user.
 */

import { HistoryScreen } from "./history-screen";
import { InputScreen } from "./input-screen";
import { accessGate } from "./model";
import { useChecker } from "./provider";
import { Redirecting } from "./redirecting";
import { ResultScreen } from "./result-screen";

/** Where each refusal sends the visitor. `next` is what lets `/login` return them to the checker. */
export const SIGN_IN_HREF = "/login?next=%2Fchecker&from=checker";
export const PLANS_HREF = "/pricing?from=checker";

export function CheckerScreen() {
  const { view, check, session, plan } = useChecker();
  const gate = accessGate(session, plan);

  if (gate === "sign-in") return <Redirecting href={SIGN_IN_HREF} label="sign-in" />;
  if (gate === "no-plan") return <Redirecting href={PLANS_HREF} label="the plans page" />;
  if (view === "result" && check) {
    return <ResultScreen payload={check.payload} text={check.text} summary={check.summary} />;
  }
  if (view === "history") return <HistoryScreen />;
  return <InputScreen />;
}
