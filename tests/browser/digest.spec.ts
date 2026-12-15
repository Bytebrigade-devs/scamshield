import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const EVIDENCE_DIR = process.env.M4_EVIDENCE_DIR?.trim();
async function shoot(page: import("@playwright/test").Page, name: string) {
  if (!EVIDENCE_DIR) return;
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  await page.screenshot({ path: join(EVIDENCE_DIR, name), fullPage: true });
}

/**
 * M4-14 — the account dashboard's activity digest, driven the way a signed-in user sees it.
 *
 * The account page reads its session from the Supabase browser client, so the spec seeds a
 * session into localStorage (the same place a real login puts it) and stubs every network call
 * that session would make: `/auth/v1/user`, `/api/subscription`, `/api/profile`, `/api/usage`
 * and `/api/history`. The history stub is the only source of the numbers, which is exactly the
 * production contract: the digest counts the server's own retained rows and nothing else.
 *
 * What is pinned: the counts and the window toggle, the honest empty/unavailable/no-access
 * states, "Not classified" keeping its real count, undetermined never reading as cleared, the
 * retention line, keyboard-operable window buttons, and the absence of any invented trend.
 */

const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Rows relative to "now" so the rolling windows are exercised, not calendar dates. */
function rows() {
  const now = Date.now();
  return [
    { createdAt: now - 1 * HOUR, snippet: "a", verdictLabel: "high risk", category: "phishing" },
    { createdAt: now - 2 * HOUR, snippet: "b", verdictLabel: "suspicious", category: "phishing" },
    { createdAt: now - 1 * DAY, snippet: "c", verdictLabel: "no obvious indicators", category: "unknown_other" },
    { createdAt: now - 2 * DAY, snippet: "d", verdictLabel: "undetermined", category: "unknown_other" },
    { createdAt: now - 8 * DAY, snippet: "e", verdictLabel: "high risk", category: "romance_scam" },
    { createdAt: now - 20 * DAY, snippet: "f", verdictLabel: "potentially suspicious", category: "fake_invoice" },
  ];
}

async function stubAccount(page: import("@playwright/test").Page, history: { status: number; body: unknown }) {
  // A session in the same storage key a real login writes; far-future expiry so no refresh runs.
  await page.addInitScript(() => {
    localStorage.setItem(
      "sb-test-project-auth-token",
      JSON.stringify({
        access_token: "test-token",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: "test-refresh",
        user: { id: "user-1", email: "digest@example.test" },
      }),
    );
  });
  await page.route("**/auth/v1/user", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "user-1", email: "digest@example.test" }) }),
  );
  await page.route("**/api/subscription", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        subscription: { plan: "guardian", status: "active", billing_cycle: "monthly", started_at: "2026-11-01T00:00:00.000Z", renews_at: "2027-01-01T00:00:00.000Z", cancelled_at: null },
        mocked: false,
        entitlement: { canRunCheck: true, status: "active", planId: "guardian", expiresAt: "2027-01-01T00:00:00.000Z", limits: null },
      }),
    }),
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ profile: { userId: "user-1", firstName: "Di", lastName: "Gest", displayName: "Di Gest", createdAt: null } }) }),
  );
  await page.route("**/api/usage", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ usage: { available: false, reason: "stub" } }) }),
  );
  await page.route("**/api/history", (route) => route.fulfill({ status: history.status, contentType: "application/json", body: JSON.stringify(history.body) }));
}

const activityCard = (page: import("@playwright/test").Page) =>
  page.locator("section.card, div.card").filter({ has: page.getByRole("heading", { name: "Your activity", exact: true }) });

test("the digest counts the served rows, and the window toggle changes the window honestly", async ({ page }) => {
  await stubAccount(page, { status: 200, body: { access: "full", entries: rows() } });
  await page.goto("/account/subscription");

  const card = activityCard(page);
  await expect(card.getByText("4 checks in the last 7 days")).toBeVisible();
  // 7-day window: high risk + suspicious flagged, one cleared, one undetermined — never merged.
  await expect(card.getByRole("term").filter({ hasText: "Flagged (high risk / suspicious / potentially suspicious)" })).toBeVisible();
  await expect(card.locator("dl > div").nth(0).locator("dd")).toHaveText("2");
  await expect(card.locator("dl > div").nth(1).locator("dd")).toHaveText("1");
  await expect(card.locator("dl > div").nth(2).locator("dd")).toHaveText("1");

  // Categories keep their real counts, including "Not classified".
  await expect(card.getByRole("listitem").filter({ hasText: "Phishing" })).toContainText("2");
  await expect(card.getByRole("listitem").filter({ hasText: "Not classified" })).toContainText("2");
  await expect(card.getByText("Most of your checks were Phishing — 2 of 4.")).toBeVisible();
  await expect(card.getByText("Showing checks kept by your plan (90 days). Older checks are removed automatically.")).toBeVisible();
  await shoot(page, "digest-7day-1440.png");

  // The 30-day window admits the two older rows: 6 total, 4 flagged.
  await card.getByRole("button", { name: "Last 30 days" }).click();
  await expect(card.getByText("6 checks in the last 30 days")).toBeVisible();
  await expect(card.locator("dl > div").nth(0).locator("dd")).toHaveText("4");
  await expect(card.getByRole("button", { name: "Last 30 days" })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "false");
  await shoot(page, "digest-30day-1440.png");
});

test("empty history says so and offers the checker, never a zero presented as activity", async ({ page }) => {
  await stubAccount(page, { status: 200, body: { access: "full", entries: [] } });
  await page.goto("/account/subscription");
  const card = activityCard(page);
  await expect(card.getByText("No checks in the last 7 days yet.")).toBeVisible();
  await expect(card.getByRole("link", { name: "Check a message" })).toHaveAttribute("href", "/checker");
  await shoot(page, "digest-empty-1440.png");
});

test("a caller with no readable entitlement gets no activity card at all", async ({ page }) => {
  await stubAccount(page, { status: 403, body: { error: "A plan or trial is needed." } });
  // No plan: the same shape the server answers for a signed-in caller without an entitlement.
  await page.route("**/api/subscription", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ subscription: null, mocked: false, entitlement: { canRunCheck: false, status: null, planId: null, expiresAt: null, limits: null } }) }),
  );
  await page.goto("/account/subscription");
  await expect(page.getByRole("heading", { name: "Your subscription", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your activity", exact: true })).toHaveCount(0);
});

test("an unavailable history read is reported honestly, not as zero counts", async ({ page }) => {
  await stubAccount(page, { status: 503, body: { error: "History is temporarily unavailable." } });
  await page.goto("/account/subscription");
  const card = activityCard(page);
  await expect(card.getByText("Your activity is unavailable right now.")).toBeVisible();
  await expect(card.getByText("0 checks")).toHaveCount(0);
});

test("the window buttons are keyboard operable and no invented trend language appears", async ({ page }) => {
  await stubAccount(page, { status: 200, body: { access: "full", entries: rows() } });
  await page.goto("/account/subscription");
  const card = activityCard(page);
  const seven = card.getByRole("button", { name: "Last 7 days" });
  // Reach it by keyboard only, the way a keyboard user would.
  for (let i = 0; i < 40; i += 1) {
    const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() === "Last 7 days");
    if (focused) break;
    await page.keyboard.press("Tab");
  }
  await expect(seven).toBeFocused();
  const ring = await seven.evaluate((el) => {
    const s = getComputedStyle(el);
    return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== "none" && s.boxShadow !== "");
  });
  expect(ring).toBe(true);
  await page.keyboard.press("Enter");
  await expect(seven).toHaveAttribute("aria-pressed", "true");

  const text = (await card.textContent()) ?? "";
  expect(text).not.toMatch(/trend|safer than|improved|streak|score/i);
});
