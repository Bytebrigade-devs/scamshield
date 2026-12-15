import type { NextRequest } from "next/server";
import { adminResponse, isCrossOrigin, requireAdminStaff } from "@/lib/admin/request";
import { verifiedUser } from "@/lib/subscription-server";

export const supportCategories = ["Billing", "Scam Feedback", "Vault Access", "General"];

function customerSupportUnavailable() {
  return adminResponse({ error: "Customer support is currently unavailable." }, 404);
}

async function supportCustomer(request: NextRequest) {
  try {
    const auth = await verifiedUser(request);
    return auth ? { db: auth.db } : { response: adminResponse({ error: "Sign in required." }, 401) };
  } catch {
    return { response: adminResponse({ error: "Account service is unavailable." }, 503) };
  }
}

function parsePage(request: NextRequest) {
  const value = new URL(request.url).searchParams.get("page") ?? "1";
  return /^[1-9][0-9]{0,3}$/.test(value) ? Number(value) : null;
}

export async function customerTickets(request: NextRequest, creating: boolean) {
  if (process.env.NEXT_PUBLIC_M5_MODE !== "backend") return customerSupportUnavailable();
  if (creating && isCrossOrigin(request)) return adminResponse({ error: "Cross-origin submissions are forbidden." }, 403);
  const access = await supportCustomer(request);
  if (access.response) return access.response;
  try {
    if (creating) {
      const input = await request.json().catch(() => null);
      const subject = typeof input?.subject === "string" ? input.subject.trim() : "";
      const body = typeof input?.body === "string" ? input.body.trim() : "";
      if (!subject || subject.length > 160 || /[\u0000-\u001f\u007f]/.test(subject)
          || !supportCategories.includes(input.category) || !body || body.length > 4000) {
        return adminResponse({ error: "Enter a subject, category and message." }, 400);
      }
      const { data, error } = await access.db.rpc("m5_open_ticket", {
        p_subject: subject, p_category: input.category, p_body: body,
      });
      if (!error && typeof data === "string") return adminResponse({ id: data }, 201);
    } else {
      const page = parsePage(request);
      if (!page) return adminResponse({ error: "Invalid page." }, 400);
      const { data, error } = await access.db.rpc("m5_my_tickets", { p_page: page });
      if (!error && Array.isArray(data)) return adminResponse({
        tickets: data.slice(0, 50), nextPage: data.length > 50 && page < 9999 ? page + 1 : null,
      });
    }
  } catch {
    // Preserve a distinguishable service failure.
  }
  return adminResponse({ error: "Support tickets are unavailable." }, 502);
}

export async function supportThread(request: NextRequest, id: string, staff: boolean, replying: boolean) {
  if (!staff && process.env.NEXT_PUBLIC_M5_MODE !== "backend") return customerSupportUnavailable();
  if (replying && isCrossOrigin(request)) return adminResponse({ error: "Cross-origin replies are forbidden." }, 403);
  const access = staff ? await requireAdminStaff(request) : await supportCustomer(request);
  if (access.response) return access.response;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return adminResponse({ error: "Invalid ticket ID." }, 400);
  }

  const unavailable = () => adminResponse({ error: "The conversation is unavailable." }, 502);
  try {
    if (replying) {
      const input = await request.json().catch(() => null);
      const body = typeof input?.body === "string" ? input.body.trim() : "";
      if (!body || body.length > 4000) return adminResponse({ error: "Enter a message of up to 4,000 characters." }, 400);
      const { data, error } = await access.db.rpc("m5_reply_ticket", { p_ticket: id, p_staff: staff, p_body: body });
      if (error?.code === "42501") return adminResponse({ error: "Ticket unavailable." }, 404);
      if (error?.code === "55000") return adminResponse({ error: "This ticket is resolved." }, 409);
      if (!error && typeof data === "string") return adminResponse({ id: data }, 201);
    } else {
      const page = parsePage(request);
      if (!page) return adminResponse({ error: "Invalid page." }, 400);
      const { data, error } = await access.db.rpc("m5_support_thread", { p_ticket: id, p_staff: staff, p_page: page });
      if (error?.code === "42501") return adminResponse({ error: "Ticket unavailable." }, 404);
      if (!error && Array.isArray(data)) return adminResponse({
        messages: data.slice(0, 50), nextPage: data.length > 50 && page < 9999 ? page + 1 : null,
      });
    }
  } catch {
    return unavailable();
  }
  return unavailable();
}
