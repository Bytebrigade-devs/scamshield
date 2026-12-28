"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import {
  AdminRole,
  AdminUser,
  AuditLogEntry,
  OverviewMetrics,
  SupportTicket,
  SystemAlert,
} from "./types/admin";
import {
  initialAuditLogs,
  initialOverviewMetrics,
  initialSupportTickets,
  initialSystemAlerts,
  initialUsers,
  initialSignupsOverTime,
  initialScamCategories,
  initialFunnelMetrics,
  initialReferralPerformance,
} from "./seed-data";
import {
  generateUsersCsv,
  generateOverviewCsv,
  generateAnalyticsCsv,
  generateAuditCsv,
} from "./csv-export";
import { m5BackendMode } from "./m5-mode";

const backendMode = m5BackendMode;
const emptyOverviewMetrics: OverviewMetrics = {
  totalSignups: 0,
  signupsGrowthPct: 0,
  activePaidSubscribers: 0,
  activePaidGrowth: 0,
  mockRevenueLKR: 0,
  revenueGrowthPct: 0,
  scamChecks: 0,
  scamChecksGrowthPct: 0,
  openSupportCount: 0,
  suspendedCount: 0,
  totalVaultEntriesCount: 0,
  avgSafetyScore: null,
};

interface AdminContextType {
  currentRole: AdminRole;
  setCurrentRole: (role: AdminRole) => void;
  adminName: string;
  adminEmail: string;
  users: AdminUser[];
  auditLogs: AuditLogEntry[];
  supportTickets: SupportTicket[];
  systemAlerts: SystemAlert[];
  metrics: OverviewMetrics;
  suspendUser: (userId: string, reason: string) => { success: boolean; error?: string };
  reactivateUser: (userId: string, reason: string) => { success: boolean; error?: string };
  replyToTicket: (ticketId: string, replyText: string) => void;
  resolveTicket: (ticketId: string) => void;
  acknowledgeAlert: (alertId: string) => void;
  exportCsvData: (reportType?: string) => void;
  resetToDefaults: () => void;
}

const AdminContext = createContext<AdminContextType | undefined>(undefined);

export function AdminProvider({
  children,
  initialRole = "none",
}: {
  children: React.ReactNode;
  initialRole?: AdminRole;
}) {
  const [currentRole, setCurrentRoleState] = useState<AdminRole>(() => {
    if (!backendMode && typeof window !== "undefined") {
      const saved = localStorage.getItem("scamshield_m5_role_v3");
      if (saved === "admin" || saved === "support" || saved === "none") {
        return saved as AdminRole;
      }
    }
    return initialRole;
  });

  const setCurrentRole = (role: AdminRole) => {
    if (backendMode) return;
    setCurrentRoleState(role);
    if (typeof window !== "undefined") {
      localStorage.setItem("scamshield_m5_role_v3", role);
      // NOTE: No document.cookie write for admin role — role is strictly verified via Supabase server-side session.
    }
  };
  const adminName =
    currentRole === "admin"
      ? "Super admin"
      : currentRole === "support"
      ? "Support admin"
      : "Standard user";

  const adminEmail = backendMode
    ? ""
    : currentRole === "admin"
    ? "superadmin@scamshield.test"
    : currentRole === "support"
    ? "support@scamshield.test"
    : "user@example.test";

  const [users, setUsers] = useState<AdminUser[]>(() => {
    if (backendMode) return [];
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("scamshield_m5_users_v3");
      if (saved) {
        try { return JSON.parse(saved); } catch { /* fallback */ }
      }
    }
    return initialUsers;
  });

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() => {
    if (backendMode) return [];
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("scamshield_m5_audit_v3");
      if (saved) {
        try { return JSON.parse(saved); } catch { /* fallback */ }
      }
    }
    return initialAuditLogs;
  });

  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>(() => {
    if (backendMode) return [];
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("scamshield_m5_tickets_v3");
      if (saved) {
        try { return JSON.parse(saved); } catch { /* fallback */ }
      }
    }
    return initialSupportTickets;
  });

  const [systemAlerts, setSystemAlerts] = useState<SystemAlert[]>(() => {
    if (backendMode) return [];
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("scamshield_m5_alerts_v3");
      if (saved) {
        try { return JSON.parse(saved); } catch { /* fallback */ }
      }
    }
    return initialSystemAlerts;
  });

  const [metrics, setMetrics] = useState<OverviewMetrics>(() =>
    backendMode ? emptyOverviewMetrics : initialOverviewMetrics
  );

  useEffect(() => {
    if (!backendMode && typeof window !== "undefined") {
      localStorage.setItem("scamshield_m5_users_v3", JSON.stringify(users));
    }
  }, [users]);

  useEffect(() => {
    if (!backendMode && typeof window !== "undefined") {
      localStorage.setItem("scamshield_m5_audit_v3", JSON.stringify(auditLogs));
    }
  }, [auditLogs]);

  useEffect(() => {
    if (!backendMode && typeof window !== "undefined") {
      localStorage.setItem("scamshield_m5_tickets_v3", JSON.stringify(supportTickets));
    }
  }, [supportTickets]);

  useEffect(() => {
    if (!backendMode && typeof window !== "undefined") {
      localStorage.setItem("scamshield_m5_alerts_v3", JSON.stringify(systemAlerts));
    }
  }, [systemAlerts]);

  // Log action helper
  const logAudit = (action: string, target: string, result: "Success" | "Denied", reason: string) => {
    const now = new Date();
    const timeStr = `${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
    const newEntry: AuditLogEntry = {
      id: `aud-${Date.now()}`,
      time: timeStr,
      admin: adminName,
      action,
      target,
      result,
      reason: reason || "-",
      ipAddress: "127.0.0.1",
    };
    setAuditLogs((prev) => [newEntry, ...prev]);
  };

  // FR-M5-10: Only Super admin can suspend accounts. Support role is rejected.
  const suspendUser = (userId: string, reason: string) => {
    const targetUser = users.find((u) => u.id === userId);
    const targetName = targetUser ? targetUser.name : `User ID: ${userId}`;

    if (currentRole !== "admin") {
      logAudit("Suspended account", targetName, "Denied", "Role limit: Support admin cannot suspend accounts (FR-M5-10)");
      return {
        success: false,
        error: "Role limit: Only Super admin can suspend accounts (FR-M5-10). Support admins cannot perform destructive moderation.",
      };
    }

    if (!targetUser) return { success: false, error: "User not found" };

    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? {
              ...u,
              status: "Suspended",
              supportNotes: [
                `Suspended by ${adminName} on ${new Date().toLocaleDateString()}. Reason: ${reason}`,
                ...u.supportNotes,
              ],
            }
          : u
      )
    );

    logAudit("Suspended account", targetName, "Success", reason);
    return { success: true };
  };

  const reactivateUser = (userId: string, reason: string) => {
    const targetUser = users.find((u) => u.id === userId);
    const targetName = targetUser ? targetUser.name : `User ID: ${userId}`;

    if (currentRole !== "admin" && currentRole !== "support") {
      logAudit("Reactivated account", targetName, "Denied", "Unauthorized role");
      return { success: false, error: "Only admins can reactivate accounts." };
    }

    if (!targetUser) return { success: false, error: "User not found" };

    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? {
              ...u,
              status: "Active",
              supportNotes: [
                `Reactivated by ${adminName} on ${new Date().toLocaleDateString()}. Reason: ${reason}`,
                ...u.supportNotes,
              ],
            }
          : u
      )
    );

    logAudit("Reactivated account", targetName, "Success", reason || "Issue resolved");
    return { success: true };
  };

  const replyToTicket = (ticketId: string, replyText: string) => {
    const now = new Date();
    const timeStr = `${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}`;

    setSupportTickets((prev) =>
      prev.map((t) => {
        if (t.id === ticketId) {
          return {
            ...t,
            status: "In progress",
            messages: [
              ...t.messages,
              {
                id: `m-${Date.now()}`,
                sender: adminName,
                senderType: "admin",
                timestamp: timeStr,
                text: replyText,
              },
            ],
          };
        }
        return t;
      })
    );

    const ticket = supportTickets.find((t) => t.id === ticketId);
    logAudit("Replied to ticket", ticket ? ticket.ticketNumber : ticketId, "Success", "Customer support reply");
  };

  const resolveTicket = (ticketId: string) => {
    setSupportTickets((prev) =>
      prev.map((t) => (t.id === ticketId ? { ...t, status: "Resolved" } : t))
    );
    const ticket = supportTickets.find((t) => t.id === ticketId);
    logAudit("Resolved ticket", ticket ? ticket.ticketNumber : ticketId, "Success", "Marked resolved by admin");
  };

  const acknowledgeAlert = (alertId: string) => {
    setSystemAlerts((prev) =>
      prev.map((a) => (a.id === alertId ? { ...a, status: "Acknowledged" } : a))
    );
    const alert = systemAlerts.find((a) => a.id === alertId);
    logAudit("Acknowledged alert", alert ? alert.alertType : alertId, "Success", "Alert reviewed by admin");
  };

  const exportCsvData = (reportType: string = "Audit_Report") => {
    let content = "";
    if (reportType === "Users") {
      content = generateUsersCsv(users);
    } else if (reportType === "Overview") {
      content = generateOverviewCsv(metrics, initialSignupsOverTime);
    } else if (reportType === "Analytics") {
      content = generateAnalyticsCsv(initialScamCategories, initialFunnelMetrics, initialReferralPerformance);
    } else {
      content = generateAuditCsv(auditLogs);
    }

    if (typeof window !== "undefined") {
      const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `ScamShield_${reportType}_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    logAudit("Exported CSV", `${reportType} report`, "Success", `Downloaded ${reportType} CSV export`);
  };

  const resetToDefaults = () => {
    if (backendMode) return;
    if (typeof window !== "undefined") {
      localStorage.removeItem("scamshield_m5_users_v3");
      localStorage.removeItem("scamshield_m5_audit_v3");
      localStorage.removeItem("scamshield_m5_tickets_v3");
      localStorage.removeItem("scamshield_m5_alerts_v3");
    }
    setUsers(initialUsers);
    setAuditLogs(initialAuditLogs);
    setSupportTickets(initialSupportTickets);
    setSystemAlerts(initialSystemAlerts);
    setMetrics(initialOverviewMetrics);
    setCurrentRole("admin");
  };

  return (
    <AdminContext.Provider
      value={{
        currentRole: backendMode ? initialRole : currentRole,
        setCurrentRole,
        adminName,
        adminEmail,
        users,
        auditLogs,
        supportTickets,
        systemAlerts,
        metrics,
        suspendUser,
        reactivateUser,
        replyToTicket,
        resolveTicket,
        acknowledgeAlert,
        exportCsvData,
        resetToDefaults,
      }}
    >
      {children}
    </AdminContext.Provider>
  );
}

export function useAdmin() {
  const context = useContext(AdminContext);
  if (!context) {
    throw new Error("useAdmin must be used within an AdminProvider");
  }
  return context;
}
