"use client";

import React from "react";
import AdminSidebar from "./AdminSidebar";
import { AdminProvider, useAdmin } from "@/lib/admin-store";
import type { AdminRole } from "@/lib/types/admin";

function AdminLayoutInner({ children }: { children: React.ReactNode }) {
  const { currentRole } = useAdmin();

  return (
    <div className="flex min-h-screen bg-background text-text antialiased font-sans">
      <AdminSidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar */}
        <header className="h-14 border-b border-border-subtle bg-surface flex items-center justify-between px-6 z-10">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              ScamShield Operations
            </span>
            <span className="text-text-muted">/</span>
            <span className="text-xs font-medium text-text-muted">
              Module 5 Administration
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs px-2.5 py-1 rounded-full font-medium bg-primary-subtle text-primary border border-primary/30">
              {currentRole === "admin" ? "Super admin" : "Support admin"}
            </span>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="max-w-7xl mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}

export default function AdminClientLayout({
  children,
  initialRole,
}: {
  children: React.ReactNode;
  initialRole: AdminRole;
}) {
  return (
    <AdminProvider initialRole={initialRole}>
      <AdminLayoutInner>{children}</AdminLayoutInner>
    </AdminProvider>
  );
}
