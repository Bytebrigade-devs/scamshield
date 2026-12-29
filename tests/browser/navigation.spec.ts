import { expect, test } from "@playwright/test";

function jwtWithRole(role?: string) {
  const payload = {
    exp: Math.floor(Date.now() / 1000) + 3600,
    app_metadata: role ? { role } : {},
  };
  const encoded = Buffer.from(JSON.stringify(payload))
    .toString("base64url");
  return `header.${encoded}.signature`;
}

test("shared module navigation connects landing, safety score, vault and plans", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "ScamShield modules" });
  await expect(nav).toBeVisible();

  for (const name of ["Home", "Scam checker", "Password vault", "Safety score", "Plans", "Support", "Sign in"]) {
    await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(nav.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");

  await nav.getByRole("link", { name: "Safety score", exact: true }).click();
  await expect(page).toHaveURL(/\/safety-score$/);
  const safetyNav = page.getByRole("navigation", { name: "ScamShield modules" });
  await expect(safetyNav.getByRole("link", { name: "Safety score", exact: true })).toHaveAttribute("aria-current", "page");

  await safetyNav.getByRole("link", { name: "Password vault", exact: true }).click();
  await expect(page).toHaveURL(/\/vault$/);
  await expect(page.getByRole("heading", { name: "Password vault", exact: true })).toBeVisible();
  const vaultNav = page.getByRole("navigation", { name: "ScamShield modules" });
  await expect(vaultNav.getByRole("link", { name: "Password vault", exact: true })).toHaveAttribute("aria-current", "page");

  await vaultNav.getByRole("link", { name: "Plans", exact: true }).click();
  await expect(page).toHaveURL(/\/pricing$/);
  const pricingNav = page.getByRole("navigation", { name: "ScamShield modules" });
  await expect(pricingNav.getByRole("link", { name: "Plans", exact: true })).toHaveAttribute("aria-current", "page");

  await pricingNav.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("module navigation shows account for signed-in user and admin only for staff", async ({ page, context }) => {
  await context.addCookies([{
    name: "scamshield_access_token",
    value: jwtWithRole("admin"),
    url: "http://127.0.0.1:3000",
  }]);
  await page.goto("/pricing");
  const nav = page.getByRole("navigation", { name: "ScamShield modules" });
  await expect(nav.getByRole("link", { name: "Account", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Admin", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
});

test("legacy signup preview redirects to real signup page", async ({ page }) => {
  await page.goto("/signup-preview");
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole("heading", { name: "Create your account", exact: true })).toBeVisible();
});

test("recovery and support pages keep a path home and back after sign-in", async ({ page }) => {
  for (const route of ["/forgot-password", "/reset-password"]) {
    await page.goto(route);
    await expect(page.getByRole("link", { name: "ScamShield", exact: true })).toHaveAttribute("href", "/");
    await expect(page.locator("#main")).toHaveCount(1);
  }
  await page.goto("/account/support");
  await expect(page.getByRole("link", { name: "Open sign-in" })).toHaveAttribute(
    "href",
    "/login?next=%2Faccount%2Fsupport",
  );
  await page.goto("/login?next=%2Faccount%2Fsupport");
  await expect(page.getByRole("link", { name: "Sign up", exact: true })).toHaveAttribute(
    "href",
    "/signup?next=%2Faccount%2Fsupport",
  );
  await expect(page.locator("#main")).toHaveCount(1);
});

test("module navigation fits phone viewport without widening page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "ScamShield modules" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
