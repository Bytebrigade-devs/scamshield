import type { NextRequest } from "next/server";
import { adminResponse, requireAdminStaff } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;

  const unavailable = () => adminResponse({ error: "Operations summary is unavailable." }, 502);
  try {
    const { data, error } = await access.db.rpc("m5_operations_summary");
    if (error?.code === "42501") return adminResponse({ error: "Verified staff role required." }, 403);
    if (error || !data) return unavailable();

    const { openSupportRequests, auditEventsToday, asOf } = data;
    if (![openSupportRequests, auditEventsToday].every((count) => Number.isSafeInteger(count) && count >= 0) ||
        typeof asOf !== "string" || !Number.isFinite(Date.parse(asOf))) return unavailable();

    return adminResponse({ openSupportRequests, auditEventsToday, asOf, timeZone: "Asia/Colombo" });
  } catch {
    return unavailable();
  }
}
