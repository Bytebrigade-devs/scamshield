"use client";

/**
 * View switch. The three screens are replaced wholesale — the same behaviour the vanilla renderer
 * had — so each one owns its own focus, scroll and measurement lifecycle.
 *
 * The two refusals are decided by server answers, never a guess (29 November 2026):
 *   - **no session** → redirect to `/login` (and back here afterwards) — the owner ruled that a
 *     visitor who is not signed in should see the sign-in page, not the checker;
 *   - **signed in, no active plan** → a **message with a button**, not an automatic jump (owner
 *     instruction, later the same day): nothing moves under the user, and the button goes to the
 *     plans page. The editor is never rendered for either case.
 * A probe still in flight keeps the editor, so a paying user is never bounced.
 */

import { HistoryScreen } from "./history-screen";
import { InputScreen } from "./input-screen";
import { SIGN_IN_HREF } from "./links";
import { accessGate } from "./model";
import { PlanRequired } from "./plan-required";
import { useChecker } from "./provider";
import { Redirecting } from "./redirecting";
import { ResultScreen } from "./result-screen";

export function CheckerScreen() {
  const { view, check, session, plan } = useChecker();
  const gate = accessGate(session, plan);

  if (gate === "sign-in") return <Redirecting href={SIGN_IN_HREF} label="sign-in" />;
  if (gate === "no-plan") return <PlanRequired />;
  if (view === "result" && check) {
    return <ResultScreen payload={check.payload} text={check.text} summary={check.summary} />;
  }
  if (view === "history") return <HistoryScreen />;
  return <InputScreen />;
}
