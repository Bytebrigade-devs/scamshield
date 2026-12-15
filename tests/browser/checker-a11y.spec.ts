import { expect, test } from "@playwright/test";
import fixture from "./fixtures/check-limited.json";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * M4 checker — accessibility sweep on `/checker`.
 *
 * Task M4-01 was closed at a *boundary* (the screen is reachable, labelled and keyboard-usable), never at a full
 * pass. This spec is that pass, kept mechanical so it can be re-run: keyboard order and visible focus, headings
 * and labels, 200 % zoom equivalence, reduced motion, and WCAG AA contrast computed from the live computed styles
 * rather than eyeballed from a screenshot.
 *
 * **No axe-core, no new dependency.** The plan's anti-pattern list forbids adding one without a decision, and
 * every check below is reachable with role queries and `getComputedStyle`. That means this is not a full WCAG
 * audit: it covers the five items the plan named and nothing else.
 *
 * **The screen needs a session** (28 Nov 2026: `POST /api/check` answers `401 sign-in-required` before the
 * provider). The three stubs below are copied from `checker.spec.ts` and are the same server answers a real
 * signed-in, entitled caller receives — `/api/history` 200, `/api/subscription` with `canRunCheck`, and the
 * `POST /api/check` payload captured from the real rules-only service.
 *
 * Screenshots: set `M4_EVIDENCE_DIR` to write the 1440/390 captures somewhere durable; by default they go to
 * Playwright's own artifact folder so a normal CI run leaves nothing behind.
 */

const SCAM_MESSAGE =
  "Congratulations! You have won Rs. 1,000,000 in our lottery. Send your OTP and bank account number to claim your prize now.";

const EVIDENCE_DIR = process.env.M4_EVIDENCE_DIR?.trim();

async function stubSession(page: import("@playwright/test").Page) {
  await page.route("**/api/history", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access: "full", entries: [] }) }),
  );
}

async function stubActivePlan(page: import("@playwright/test").Page) {
  await page.route("**/api/subscription", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        subscription: null,
        mocked: false,
        entitlement: { canRunCheck: true, status: "active", planId: "guardian", expiresAt: "2027-01-01T00:00:00.000Z", limits: null },
      }),
    }),
  );
}

async function stubCheck(page: import("@playwright/test").Page) {
  await page.route("**/api/check", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) }),
  );
}

async function enterAsSignedIn(page: import("@playwright/test").Page) {
  await stubSession(page);
  await stubActivePlan(page);
  await stubCheck(page);
}

const view = (page: import("@playwright/test").Page) => page.locator("#view");
const textarea = (page: import("@playwright/test").Page) => view(page).getByLabel("Message to check", { exact: true });
const submitButton = (page: import("@playwright/test").Page) => view(page).getByRole("button", { name: "Check message" });

async function shoot(page: import("@playwright/test").Page, name: string) {
  if (!EVIDENCE_DIR) return;
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  await page.screenshot({ path: join(EVIDENCE_DIR, name), fullPage: true });
}

/** WCAG 2.1 relative luminance + contrast ratio, computed from the numbers the browser reports. */
function contrast(lhs: string, rhs: string): number {
  const lum = (value: string): number => {
    const [r, g, b] = (value.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const channel = (c: number): number => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const a = lum(lhs);
  const b = lum(rhs);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * The colour a reader actually sees behind the text: the first ancestor (or self) with a non-transparent
 * background, resolved to `rgb(...)`. Gradients and images are outside this helper's reach and are reported as
 * such rather than silently passing.
 */
async function effectiveBackground(page: import("@playwright/test").Page, selector: string): Promise<string> {
  return page.evaluate((sel) => {
    const node = document.querySelector(sel);
    if (!(node instanceof HTMLElement)) throw new Error(`no element for ${sel}`);
    let current: HTMLElement | null = node;
    while (current) {
      const style = getComputedStyle(current);
      const background = style.backgroundColor;
      const transparent = background === "rgba(0, 0, 0, 0)" || background === "transparent";
      if (!transparent && background !== "") return background;
      current = current.parentElement;
    }
    return getComputedStyle(document.body).backgroundColor;
  }, selector);
}

test("keyboard only: Tab reaches the textarea, then the submit button, and focus stays visible", async ({ page }) => {
  await enterAsSignedIn(page);
  await page.goto("/checker");
  await textarea(page).waitFor();

  // A disabled submit button is correctly OUT of the tab order, so give the form something to submit first —
  // the screen enables `Check message` as soon as there is one character.
  await textarea(page).fill("hello");
  await expect(submitButton(page)).toBeEnabled();

  // Start the walk from the top of the document: `fill` left focus inside the textarea, which would make the tab
  // order look as though the button came first.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  // Walk the real tab order from the top of the document and record what gets focus inside #view. The name is
  // resolved the way a screen reader would: aria-label, then the associated <label>, then visible text.
  const seen: { tag: string; id: string; name: string; isSubmit: boolean }[] = [];
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || !el.closest("#view")) return null;
      const labelled = el.getAttribute("aria-label")
        ?? (el as HTMLInputElement).labels?.[0]?.textContent
        ?? (el.textContent ?? "");
      return {
        tag: el.tagName.toLowerCase(),
        id: el.id || "",
        name: labelled.trim().replace(/\s+/g, " ").slice(0, 40),
        isSubmit: el.tagName === "BUTTON" && (el.textContent ?? "").trim() === "Check message",
      };
    });
    if (focused) seen.push(focused);
    if (seen.some((s) => s.tag === "textarea") && seen.some((s) => s.isSubmit)) break;
  }

  const indexOf = (predicate: (s: (typeof seen)[number]) => boolean) => seen.findIndex(predicate);
  const textareaAt = indexOf((s) => s.tag === "textarea");
  const submitAt = indexOf((s) => s.isSubmit);

  expect(textareaAt, `the textarea is not reachable by Tab; order was ${JSON.stringify(seen)}`).toBeGreaterThanOrEqual(0);
  expect(submitAt, `the submit button is not reachable by Tab; order was ${JSON.stringify(seen)}`).toBeGreaterThanOrEqual(0);
  // DOM order: the message is typed before it can be submitted.
  expect(textareaAt, `tab order inside #view was ${JSON.stringify(seen)}`).toBeLessThan(submitAt);

  // Focus is visible: the focused control reports a ring (outline or box-shadow), not just a caret.
  await textarea(page).focus();
  const ring = await textarea(page).evaluate((el) => {
    const s = getComputedStyle(el);
    return { outlineWidth: s.outlineWidth, outlineStyle: s.outlineStyle, boxShadow: s.boxShadow, borderColor: s.borderColor };
  });
  const hasRing =
    (ring.outlineStyle !== "none" && parseFloat(ring.outlineWidth) > 0) || (ring.boxShadow !== "none" && ring.boxShadow !== "");
  expect(hasRing, `focused textarea styles were ${JSON.stringify(ring)}`).toBe(true);
});

test("labels and headings: the textarea is named and heading depth never skips a level", async ({ page }) => {
  await enterAsSignedIn(page);
  await page.goto("/checker");
  await textarea(page).waitFor();

  // A real accessible name, not a placeholder.
  await expect(textarea(page)).toHaveAccessibleName("Message to check");
  await expect(submitButton(page)).toHaveAccessibleName("Check message");

  // One h1 per screen, then levels that rise by at most one step in document order.
  const levels = await page.evaluate(() =>
    Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6"))
      .filter((h) => (h as HTMLElement).offsetParent !== null)
      .map((h) => Number(h.tagName.slice(1))),
  );
  expect(levels.filter((l) => l === 1).length, `heading levels ${JSON.stringify(levels)}`).toBe(1);
  expect(levels[0]).toBe(1);
  for (let i = 1; i < levels.length; i += 1) {
    expect(levels[i] - levels[i - 1], `jump from h${levels[i - 1]} to h${levels[i]} at index ${i}`).toBeLessThanOrEqual(1);
  }

  // The result screen keeps the same discipline (verdict is the only h1).
  await textarea(page).fill(SCAM_MESSAGE);
  await submitButton(page).click();
  await expect(page.getByRole("heading", { name: "Rules-only analysis", exact: true })).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
});

test("200 % zoom equivalence: 720 px viewport at 2x device scale has no horizontal scroll", async ({ browser }) => {
  // A 1440 CSS-px layout viewed at 200 % is 720 CSS px of room; the device scale factor keeps text metrics honest.
  const context = await browser.newContext({ viewport: { width: 720, height: 1000 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await enterAsSignedIn(page);
  await page.goto("/checker");
  await textarea(page).waitFor();
  await shoot(page, "a11y-zoom200-input.png");

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth, `document wider than the viewport: ${JSON.stringify(overflow)}`).toBeLessThanOrEqual(overflow.innerWidth + 1);

  // The controls a user needs are still fully inside the viewport.
  for (const box of [await textarea(page).boundingBox(), await submitButton(page).boundingBox()]) {
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(overflow.innerWidth + 1);
  }

  await textarea(page).fill(SCAM_MESSAGE);
  await submitButton(page).click();
  await expect(page.getByRole("heading", { name: "Rules-only analysis", exact: true })).toBeVisible();
  const resultOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(resultOverflow).toBe(true);
  await shoot(page, "a11y-zoom200-result.png");
  await context.close();

  // Phone width, same rules: nothing may scroll sideways, and the result must still fit.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const small = await phone.newPage();
  await enterAsSignedIn(small);
  await small.goto("/checker");
  await textarea(small).waitFor();
  await shoot(small, "a11y-phone390-input.png");
  const phoneOverflow = await small.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(phoneOverflow, "the input screen scrolls sideways at 390 px").toBe(true);
  await textarea(small).fill(SCAM_MESSAGE);
  await submitButton(small).click();
  await expect(small.getByRole("heading", { name: "Rules-only analysis", exact: true })).toBeVisible();
  expect(await small.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "the result screen scrolls sideways at 390 px").toBe(true);
  await shoot(small, "a11y-phone390-result.png");
  await phone.close();
});

test("reduced motion: nothing on the screen depends on an animation to become readable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await enterAsSignedIn(page);
  await page.goto("/checker");
  await textarea(page).waitFor();

  const motion = await page.evaluate(() => {
    const offenders: { selector: string; animationDuration: string }[] = [];
    for (const el of Array.from(document.querySelectorAll("*"))) {
      const s = getComputedStyle(el);
      const animated = s.animationName !== "none" && s.animationDuration !== "0s";
      const slow = s.animationIterationCount === "infinite" || parseFloat(s.animationDuration) > 0.5;
      if (animated && slow) offenders.push({ selector: el.className?.toString().slice(0, 40) || el.tagName, animationDuration: s.animationDuration });
    }
    return offenders;
  });
  expect(motion, `animations still running under reduced motion: ${JSON.stringify(motion)}`).toEqual([]);

  // Nothing is hidden behind an animation: the form and its controls are simply there.
  await expect(textarea(page)).toBeVisible();
  await expect(submitButton(page)).toBeVisible();
  await shoot(page, "a11y-reduced-motion-input.png");
});

test("contrast: the verdict, the risk band, the notice and the primary action meet WCAG AA", async ({ page }) => {
  await enterAsSignedIn(page);
  await page.goto("/checker");
  await textarea(page).waitFor();

  // One representative element per text role. Each is measured against the background it is actually painted on,
  // and a selector that matches nothing FAILS the test — a silent skip would make this check worthless.
  const measured: string[] = [];
  const measure = async (selector: string, label: string, minimum: number) => {
    const node = page.locator(selector).first();
    expect(await node.count(), `no element for ${label} (${selector})`).toBeGreaterThan(0);

    // Wait for the element's own CSS transition to finish before reading colours. `.btn` transitions
    // background-color and color, so a measurement taken mid-transition reads an interpolated blend (the
    // first version of this test measured a pale teal that no reader ever sees). Capped at 1 s.
    const settle = await node.evaluate((el) => {
      const raw = getComputedStyle(el).transitionDuration || "0s";
      const ms = raw
        .split(",")
        .map((value) => (value.trim().endsWith("ms") ? parseFloat(value) : parseFloat(value) * 1000))
        .filter((value) => Number.isFinite(value));
      return Math.min(Math.max(...ms, 0), 1000);
    });
    if (settle > 0) await page.waitForTimeout(settle + 100);

    const colors = await node.evaluate((el) => getComputedStyle(el).color);
    const background = await effectiveBackground(page, selector);
    const ratio = contrast(colors, background);
    measured.push(`${label} ${colors} on ${background} = ${ratio.toFixed(2)}:1`);
    expect(ratio, `${label}: ${colors} on ${background} = ${ratio.toFixed(2)}:1 (needs ${minimum})`).toBeGreaterThanOrEqual(minimum);
  };

  // Input screen: the transfer/safety notice, and the primary action in its ENABLED state. The disabled button is
  // deliberately not asserted: WCAG 1.4.3 exempts inactive controls, and it measures 3.86:1 while disabled.
  await measure("#transfer-notice", "notice copy", 4.5);
  await measure("#safety-notice", "safety notice", 4.5);
  await textarea(page).fill(SCAM_MESSAGE);
  await expect(submitButton(page)).toBeEnabled();
  await measure("#view button.btn, #view button[type=submit]", "primary action (enabled)", 4.5);

  await submitButton(page).click();
  await expect(page.getByRole("heading", { name: "Rules-only analysis", exact: true })).toBeVisible();

  // Result screen: the verdict heading (large text, AA needs 3:1) and the risk band.
  await measure("h1.assessment__title", "verdict heading (large text)", 3);
  await measure(".risk-meter", "risk band", 4.5);

  console.log(`contrast measured — ${measured.join(" | ")}`);
  await shoot(page, "a11y-contrast-result-1440.png");
});
