import type { NextRequest } from "next/server";
import { adminResponse, isCrossOrigin, requireAdminStaff } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (isCrossOrigin(request)) return adminResponse({ error: "Cross-origin ticket updates are forbidden." }, 403);
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;

  const { id } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return adminResponse({ error: "Invalid ticket ID." }, 400);
  }

  const unavailable = () => adminResponse({ error: "Could not resolve the ticket." }, 502);
  try {
    const { data, error } = await access.db.rpc("m5_resolve_support_ticket", { p_id: id });
    if (error?.code === "42501") return adminResponse({ error: "Verified staff role required." }, 403);
    if (error || typeof data !== "boolean") return unavailable();
    if (!data) return adminResponse({ error: "Ticket not found." }, 404);
    return adminResponse({ status: "Resolved" });
  } catch {
    return unavailable();
  }
}
