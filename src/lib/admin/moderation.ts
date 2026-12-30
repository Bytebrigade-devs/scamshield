import type { NextRequest } from "next/server";
import { adminResponse, isCrossOrigin, requireAdminStaff } from "@/lib/admin/request";
import { canReactivateAccount, canSuspendAccount } from "@/lib/admin/rbac";
import { subscriptionWriter } from "@/lib/subscription-server";

export async function moderateSubscription(request: NextRequest, id: string, action: "suspend" | "reactivate") {
  if (isCrossOrigin(request)) return adminResponse({ error: "Cross-origin updates are forbidden." }, 403);
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return adminResponse({ error: "Invalid account ID." }, 400);
  }

  // Send both staff roles through the procedure so verified support denials are audited.
  const permitted = action === "suspend" ? canSuspendAccount(access.role) : canReactivateAccount(access.role);
  const body = await request.json().catch(() => null);
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (permitted && (!reason || reason.length > 500 || /[\u0000-\u001f\u007f]/.test(reason))) {
    return adminResponse({ error: "Enter a reason between 1 and 500 characters." }, 400);
  }

  const unavailable = () => adminResponse({ error: "Could not update the subscription." }, 502);
  try {
    const { data, error } = await subscriptionWriter().rpc("m5_moderate_subscription", {
      p_actor: access.userId, p_user: id, p_action: action, p_reason: permitted ? reason : "", p_permitted: permitted,
    });
    if (error) return unavailable();
    if (data === "denied") return adminResponse({ error: "Administrator access is required." }, 403);
    if (data === "missing") return adminResponse({ error: "No subscription was found." }, 404);
    if (data === "conflict") return adminResponse({ error: "There is no unchanged, valid subscription to restore." }, 409);
    if (data === "invalid") return adminResponse({ error: "Invalid moderation request." }, 400);
    if (data === "updated" || data === "already") return adminResponse({ status: data });
    return unavailable();
  } catch {
    return unavailable();
  }
}
