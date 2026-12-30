"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  BarChart3,
  Mail,
  FileText,
  Shield,
  Activity,

  ShieldCheck,

  KeyRound,
} from "lucide-react";
import { canReadAuditLogs } from "@/lib/admin/rbac";
import { useAdmin } from "@/lib/admin-store";
import { m5BackendMode } from "@/lib/m5-mode";
import { AdminRole } from "@/lib/types/admin";

export default function AdminSidebar() {
  const pathname = usePathname();
  const { currentRole, setCurrentRole, adminName } = useAdmin();

  const navItems = [
    { name: "Overview", href: "/admin", icon: LayoutDashboard },
    { name: "Users", href: "/admin/users", icon: Users },
    { name: "Analytics", href: "/admin/analytics", icon: BarChart3 },
    { name: "Support inbox", href: "/admin/support-inbox", icon: Mail },
    ...(!m5BackendMode || canReadAuditLogs(currentRole)
      ? [{ name: "Audit log", href: "/admin/audit-log", icon: FileText }] : []),
    { name: "Safety score", href: "/admin/safety-scores", icon: Shield },
    { name: "Monitoring", href: "/admin/monitoring", icon: Activity },
  ];

  return (
    <aside className="w-60 flex-shrink-0 bg-surface border-r border-border-subtle flex flex-col justify-between min-h-screen">
      {/* Top Section */}
      <div>
        {/* Brand Header */}
        <div className="p-6 pb-5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-primary-subtle border border-primary/30 flex items-center justify-center text-primary">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-text leading-tight">ScamShield</h1>
            <p className="text-xs text-text-muted font-medium">Admin console</p>
          </div>
        </div>

        {/* Navigation Items */}
        <nav className="px-3 space-y-1 mt-1">
          {navItems.map((item) => {
            const isActive =
              item.href === "/admin"
                ? pathname === "/admin"
                : pathname?.startsWith(item.href) ?? false;
            const Icon = item.icon;

            return (
              <Link
                key={item.name}
                href={item.href}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-primary-subtle text-primary font-semibold"
                    : "text-text-muted hover:text-text hover:bg-background"
                }`}
              >
                <Icon
                  className={`w-4 h-4 ${
                    isActive ? "text-primary" : "text-text-muted"
                  }`}
                />
                <span>{item.name}</span>
              </Link>
            );
          })}
        </nav>

        {/* Governance / Roles Link */}
        <div className="px-3 pt-4 border-t border-border-subtle mt-4">
          <Link
            href="/admin/roles"
            className={`flex items-center gap-3 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              pathname === "/admin/roles"
                ? "bg-primary-subtle text-primary font-semibold"
                : "text-text-muted hover:text-text hover:bg-background"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-text-muted" />
            <span>Roles and permissions</span>
          </Link>
          <Link
            href="/"
            className="flex items-center gap-3 px-3.5 py-2 rounded-lg text-xs font-medium text-text-muted hover:text-text hover:bg-background transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-text-muted" />
            <span>ScamShield home</span>
          </Link>
          <Link
            href="/account/subscription"
            className="flex items-center gap-3 px-3.5 py-2 rounded-lg text-xs font-medium text-text-muted hover:text-text hover:bg-background transition-colors"
          >
            <Users className="w-3.5 h-3.5 text-text-muted" />
            <span>Your account</span>
          </Link>
        </div>
      </div>

      {/* Bottom Footer: User Status & Role Switcher */}
      <div className="p-4 border-t border-border-subtle bg-background m-3 rounded-xl">
        <div className="text-xs text-text-muted">Signed in as</div>
        <div className="mt-1 flex items-center justify-between">
          <span className="text-sm font-semibold text-text">{adminName}</span>
          <span className="w-2 h-2 rounded-full bg-success" title="Online"></span>
        </div>
        <div className="text-[11px] text-text-muted mt-0.5">
          {m5BackendMode ? "Verified staff session" : "Synthetic data only"}
        </div>

        {/* Interactive Role Switcher for Presentation & Viva */}
        {!m5BackendMode && <div className="mt-3 pt-2 border-t border-border-subtle">
          <label htmlFor="role-select" className="text-[11px] font-medium text-text-muted block mb-1">
            Simulate Role:
          </label>
          <select
            id="role-select"
            value={currentRole}
            onChange={(e) => setCurrentRole(e.target.value as AdminRole)}
            className="w-full text-xs bg-surface border border-border-subtle rounded-md px-2 py-1 text-text focus:outline-none focus:border-primary"
          >
            <option value="admin">Super admin (Full access)</option>
            <option value="support">Support admin (Role limits)</option>
            <option value="none">No admin role (Deny view)</option>
          </select>
        </div>}
      </div>
    </aside>
  );
}
