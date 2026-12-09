import type { AdminRole } from "../types/admin.ts";

/**
 * Pure authorization rules for the admin console (FR-M5-01 / FR-M5-10).
 * Single source of truth: middleware, the admin layout, and the tests all
 * import these helpers instead of re-declaring them.
 */
export function resolveAdminRole(rawRole: string | null | undefined): AdminRole {
  if (!rawRole) return "none";
  const normalized = String(rawRole).trim().toLowerCase();
  if (normalized === "admin") return "admin";
  if (normalized === "support") return "support";
  return "none";
}

export function canAccessAdminArea(role: AdminRole): boolean {
  return role === "admin" || role === "support";
}

export function canSuspendAccount(role: AdminRole): boolean {
  return role === "admin";
}

export const canReactivateAccount = canSuspendAccount;

export function canReadAuditLogs(role: AdminRole): boolean {
  return role === "admin";
}

export function canViewRevenue(role: AdminRole): boolean {
  return role === "admin" || role === "support";
}

export function canModifyPricingOrRoles(role: AdminRole): boolean {
  return role === "admin";
}
