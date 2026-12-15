import type { NextRequest } from "next/server";
import { adminResponse, requireAdminStaff } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;

  const params = new URL(request.url).searchParams;
  const status = params.get("status");
  const search = (params.get("search") ?? "").trim();
  const category = params.get("category");
  const priority = params.get("priority");
  const page = params.get("page") ?? "1";
  if ((status !== null && !["Open", "In Progress", "Resolved"].includes(status)) ||
      search.length > 100 || /[\u0000-\u001f\u007f]/.test(search) ||
      (category !== null && !["Billing", "Scam Feedback", "Vault Access", "General"].includes(category)) ||
      (priority !== null && !["High", "Medium", "Low"].includes(priority)) ||
      !/^[1-9][0-9]{0,3}$/.test(page)) {
    return adminResponse({ error: "Invalid ticket filters or page." }, 400);
  }

  const unavailable = () => adminResponse({ error: "Support tickets are unavailable." }, 502);
  try {
    const pageNumber = Number(page);
    const { data, error } = await access.db.rpc("m5_list_support_tickets", {
      p_status: status, p_page: pageNumber, p_search: search, p_category: category, p_priority: priority,
    });
    if (error?.code === "42501") return adminResponse({ error: "Verified staff role required." }, 403);
    if (error || !Array.isArray(data)) return unavailable();
    return adminResponse({
      tickets: data.slice(0, 50).map((ticket) => ({
        id: ticket.id,
        ticketNumber: ticket.ticket_number,
        email: ticket.user_email,
        subject: ticket.subject,
        category: ticket.category,
        status: ticket.status,
        priority: ticket.priority,
        createdAt: ticket.created_at,
        updatedAt: ticket.updated_at,
      })),
      nextPage: data.length > 50 && pageNumber < 9999 ? pageNumber + 1 : null,
    });
  } catch {
    return unavailable();
  }
}
