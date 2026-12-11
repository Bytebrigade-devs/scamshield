import { NextResponse, type NextRequest } from "next/server";
import { canAccessAdminArea, resolveAdminRole } from "@/lib/admin/rbac";
import { verifiedUser } from "@/lib/subscription-server";

export function adminResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function requireAdminStaff(request: NextRequest) {
  const token = request.cookies.get("scamshield_access_token")?.value;
  if (!token) return { response: adminResponse({ error: "Sign in required." }, 401) };

  let auth: Awaited<ReturnType<typeof verifiedUser>>;
  try {
    // Verify the same credential as middleware before doing any database work.
    auth = await verifiedUser(new Request(request.url, {
      headers: { Authorization: `Bearer ${token}` },
    }));
  } catch {
    return { response: adminResponse({ error: "Account service is unavailable." }, 503) };
  }

  if (!auth) return { response: adminResponse({ error: "Sign in required." }, 401) };
  const role = resolveAdminRole(auth.user.app_metadata?.role);
  if (!canAccessAdminArea(role)) {
    return { response: adminResponse({ error: "Verified staff role required.", code: "UNAUTHORIZED_ADMIN_ROLE" }, 403) };
  }
  return { db: auth.db, role, userId: auth.user.id };
}

export function isCrossOrigin(request: NextRequest) {
  // Browsers set Fetch Metadata themselves. This also handles requests for
  // which Referrer-Policy suppresses Origin, or Next normalizes the host.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null) return fetchSite !== "same-origin";
  const origin = request.headers.get("origin");
  return origin !== null && origin !== new URL(request.url).origin;
}

export async function denyAdminExport(db: NonNullable<Awaited<ReturnType<typeof requireAdminStaff>>["db"]>,
    target: "Audit log" | "User directory" | "Overview") {
  try {
    const { error } = await db.rpc("m5_record_export_denial", { p_target: target });
    if (!error || error.code === "42501") {
      return adminResponse({ error: "Only administrators can export these records." }, 403);
    }
  } catch {
    // A failed audit append must never allow the export.
  }
  return adminResponse({ error: "Export is unavailable." }, 502);
}
