import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveAdminRole,
  canAccessAdminArea,
  canSuspendAccount,
  canViewRevenue,
  canModifyPricingOrRoles,
} from "../src/lib/admin/rbac.ts";

/**
 * Authorization rules (FR-M5-01 / FR-M5-10), imported from the same module
 * the middleware and admin layout use. Middleware behaviour itself is
 * covered by scripts/test-admin-middleware.cjs.
 */

test("Negative RBAC test: missing or empty role denies access", () => {
  assert.equal(resolveAdminRole(undefined), "none");
  assert.equal(resolveAdminRole(null), "none");
  assert.equal(resolveAdminRole(""), "none");
  assert.equal(canAccessAdminArea(resolveAdminRole(null)), false);
});

test("Negative RBAC test: standard user, guest, or invalid role is rejected", () => {
  assert.equal(resolveAdminRole("user"), "none");
  assert.equal(resolveAdminRole("guest"), "none");
  assert.equal(resolveAdminRole("authenticated"), "none");
  assert.equal(resolveAdminRole("superadmin"), "none"); // unified to 'admin'
  assert.equal(resolveAdminRole("security_analyst"), "none"); // unapproved role
  assert.equal(resolveAdminRole("attacker"), "none");
  assert.equal(canAccessAdminArea(resolveAdminRole("user")), false);
});

test("Negative RBAC test: Support admin is denied account suspension and pricing changes (FR-M5-10)", () => {
  const role = resolveAdminRole("support");
  assert.equal(role, "support");
  assert.equal(canAccessAdminArea(role), true);
  // Negative checks for Support role limits
  assert.equal(canSuspendAccount(role), false, "Support admin must NOT be able to suspend accounts (FR-M5-10)");
  assert.equal(canModifyPricingOrRoles(role), false, "Support admin must NOT be able to modify pricing or roles");
  assert.equal(canViewRevenue(role), true, "Support admin has view access to revenue");
});

test("Positive RBAC test: Super admin has full privileges", () => {
  const role = resolveAdminRole("admin");
  assert.equal(role, "admin");
  assert.equal(canAccessAdminArea(role), true);
  assert.equal(canSuspendAccount(role), true);
  assert.equal(canModifyPricingOrRoles(role), true);
  assert.equal(canViewRevenue(role), true);
});
