import { test, expect } from "@playwright/test";

const routes = ["/vault", "/vault/new", "/vault/notes", "/vault/folders", "/vault/activity", "/vault/health", "/vault/generator", "/vault/locked"];

test("vault never displays seeded credentials and requires account/backend access", async ({ page }) => {
  await page.goto("/vault");
  await expect(page.locator("h1")).toBeVisible();
  const body = await page.locator("body").innerText();
  for (const formerSeed of ["Nimal Perera", "nimal.perera@example.com", "Example-Reused!24", "Recovery reminders", "Netflix", "Continue with demo data"]) {
    expect(body).not.toContain(formerSeed);
  }
  await expect(page.getByText(/Verifying sign-in|Sign in with your ScamShield account|Create a separate passphrase|vault database is not ready/i)).toBeVisible();
});

test("all vault routes remain behind the locked or unavailable access gate", async ({ page }) => {
  for (const route of routes) {
    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByRole("link", { name: "Add item", exact: true })).toHaveCount(0);
    const body = await page.locator("body").innerText();
    expect(body).not.toContain("Demo vault unlocked");
    expect(body).not.toContain("Continue with demo data");
  }
});

test("account identity is required before vault content can be opened", async ({ page }) => {
  await page.goto("/vault/locked");
  const signInLink = page.getByRole("link", { name: "Go to sign in" });
  if (await signInLink.isVisible().catch(() => false)) {
    await expect(signInLink).toHaveAttribute("href", "/login");
  } else {
    await expect(page.getByRole("heading", { name: /Vault service unavailable|Set up your vault|Unlock your vault|Checking your account/ })).toBeVisible();
  }
});

test("the UI does not write vault information to local or session browser storage", async ({ page }) => {
  await page.goto("/vault");
  const values = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(values).not.toMatch(/ciphertext|vault passphrase|password|username|vault_items/i);
});
