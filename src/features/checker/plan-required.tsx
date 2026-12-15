"use client";

/**
 * M4 checker — "signed in, but no active plan": a message with a button, never an automatic jump.
 *
 * Owner instruction (29 Nov 2026): do not redirect to the plans page. A signed-in caller whose plan
 * is missing or expired gets the reason here, with a button they choose to press — so nothing moves
 * under them, and the checker is never shown to someone who cannot use it.
 *
 * Same vocabulary as the rest of the page: one heading, one sentence about why, one clear action,
 * and what is *not* happening. A refusal must never read like a safety verdict, so it says plainly
 * that no check has been run.
 */

import { PageHeading, useHeadingFocus } from "./ui";
import { PLANS_HREF } from "./links";

export function PlanRequired() {
  useHeadingFocus();

  return (
    <>
      <PageHeading
        eyebrow="Scam checker"
        title="Your plan is not active"
        subtitle="Checks run under your own plan, so a valid plan or trial is needed before a message can be analysed."
      />

      <div className="card" role="region" aria-label="Plan required">
        <h2 className="card__title">A plan or trial is needed</h2>
        <p className="card__helper">
          Nothing you type is sent anywhere until a check is submitted, and no check has been run. A plan or trial is
          what makes a check possible; it never changes how carefully a message is read.
        </p>

        <p>
          <a className="button button--primary" href={PLANS_HREF}>
            Choose a plan or start the 7-day trial
          </a>
        </p>

        <p>
          <a className="link" href="/account/subscription">
            View your subscription and how many checks are left
          </a>
        </p>
      </div>
    </>
  );
}
