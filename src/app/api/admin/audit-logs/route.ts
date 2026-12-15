import type { NextRequest } from "next/server";
import { adminResponse, denyAdminExport, isCrossOrigin, requireAdminStaff } from "@/lib/admin/request";
import { canReadAuditLogs } from "@/lib/admin/rbac";
import { generateAdminCsv } from "@/lib/csv-export";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const invalidText = (value: string) => value.length > 100 || /[\u0000-\u001f\u007f]/.test(value);
const validDate = (value: string | null) => {
  if (value === null) return true;
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

async function readAuditLogs(request: NextRequest, exporting: boolean) {
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;
  if (!canReadAuditLogs(access.role)) {
    return exporting ? denyAdminExport(access.db, "Audit log")
      : adminResponse({ error: "Administrator access is required to read the audit log." }, 403);
  }

  const params = new URL(request.url).searchParams;
  const search = (params.get("search") ?? "").trim();
  const action = params.get("action")?.trim() || null;
  const role = params.get("role");
  const from = params.get("from");
  const to = params.get("to");
  const page = params.get("page") ?? "1";
  if (invalidText(search) || (action !== null && invalidText(action)) ||
      (role !== null && role !== "admin" && role !== "support") ||
      !validDate(from) || !validDate(to) || (from && to && from > to) ||
      !/^[1-9][0-9]{0,3}$/.test(page) || (exporting && page !== "1")) {
    return adminResponse({ error: "Invalid audit filters or page." }, 400);
  }

  const pageNumber = Number(page);
  const unavailable = () => adminResponse({ error: "The audit log is unavailable." }, 502);
  try {
    const { data, error } = await access.db.rpc("m5_read_audit_logs", {
      p_search: search,
      p_action: action,
      p_role: role,
      p_from: from,
      p_to: to,
      p_page: pageNumber,
      p_export: exporting,
    });
    if (error?.code === "42501") return adminResponse({ error: "Verified role required." }, 403);
    if (exporting && error?.code === "54000") {
      return adminResponse({ error: "Narrow the filters to export at most 500 audit records." }, 413);
    }
    if (error || !Array.isArray(data)) return unavailable();

    const rows = (exporting ? data : data.slice(0, 50)).map((row) => ({
      id: row.id,
      time: row.created_at,
      admin: row.admin_email,
      role: row.admin_role,
      action: row.action,
      target: row.target_identifier,
      reason: row.details,
    }));
    if (!exporting) {
      return adminResponse({
        entries: rows,
        nextPage: data.length > 50 && pageNumber < 9999 ? pageNumber + 1 : null,
      });
    }

    const header = ["ID", "Time", "Administrator", "Role", "Action", "Target", "Reason"];
    const csv = generateAdminCsv(header, rows.map((row) => Object.values(row)));
    return new Response(csv, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="scamshield-audit-log.csv"',
      },
    });
  } catch {
    return unavailable();
  }
}

export function GET(request: NextRequest) {
  return readAuditLogs(request, false);
}

export function POST(request: NextRequest) {
  if (isCrossOrigin(request)) {
    return adminResponse({ error: "Cross-origin audit exports are forbidden." }, 403);
  }
  return readAuditLogs(request, true);
}
