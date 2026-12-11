import React from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { ShieldAlert, LogOut } from "lucide-react";
import AdminClientLayout from "@/components/admin/AdminClientLayout";
import { resolveAdminRole, canAccessAdminArea } from "@/lib/admin/rbac";
import type { AdminRole } from "@/lib/types/admin";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Read verified header set by middleware after validating Supabase session
  // Client cookies are not trusted or used to determine admin role.
  const headersList = await headers();
  const rawRole = headersList.get("x-admin-role");
  const resolvedRole: AdminRole = resolveAdminRole(rawRole);

  // Server-side gating (FR-M5-01 / FR-M5-10):
  // Non-admin users are strictly blocked at the server level.
  if (!canAccessAdminArea(resolvedRole)) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-surface rounded-2xl border border-border-subtle p-8 shadow-sm text-center">
          <div className="w-12 h-12 rounded-xl bg-primary-subtle border border-primary/30 text-primary flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="text-xs font-semibold text-primary uppercase tracking-wide mb-1">
            Admin role required
          </div>
          <h2 className="text-xl font-bold text-text mb-3">
            You do not have access to the admin console
          </h2>
          <p className="text-sm text-text-muted mb-6 leading-relaxed">
            Your account does not have a verified admin role (FR-M5-01). Contact a super administrator to request access.
          </p>

          <div className="flex justify-center">
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-border-control bg-surface hover:bg-background text-text text-sm font-medium transition shadow-sm"
            >
              <LogOut className="w-4 h-4" />
              Back to safe area
            </Link>
          </div>

          <div className="mt-6 pt-4 border-t border-border-subtle text-xs text-text-muted">
            Enforced by server-side role inspection. No client-side bypass permitted.
          </div>
        </div>
      </div>
    );
  }

  return (
    <AdminClientLayout initialRole={resolvedRole}>
      {process.env.M5_SYNTHETIC_PREVIEW === "1" && (
        <p className="mb-4 rounded-lg border border-warning-border bg-warning-subtle px-4 py-2 text-sm text-warning">
          Isolated preview. All records and actions use fictional test data.
        </p>
      )}
      {children}
    </AdminClientLayout>
  );
}
