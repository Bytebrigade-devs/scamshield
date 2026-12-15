import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { resolveAdminRole } from "@/lib/admin/rbac";
import type { AdminRole } from "@/lib/types/admin";

/**
 * Verify the caller's Supabase access token and read the role from
 * app_metadata only (server-set, not user-writable). Fail closed.
 */
async function verifiedAdminRole(token: string | undefined): Promise<AdminRole> {
  if (!token) return "none";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return "none";
  try {
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) return "none";
    return resolveAdminRole(data.user.app_metadata?.role);
  } catch {
    return "none";
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Intercept all /admin routes
  if (pathname.startsWith("/admin") || pathname.startsWith("/api/admin")) {
    // The role is derived only from a server-verified Supabase token.
    // Client-supplied role cookies or headers are never trusted.
    const token = request.cookies.get("scamshield_access_token")?.value;
    const role = await verifiedAdminRole(token);

    // For API routes under /api/admin, return 403 Forbidden if not admin or support
    if (pathname.startsWith("/api/admin")) {
      if (role !== "admin" && role !== "support") {
        return NextResponse.json(
          {
            error: "Forbidden: Verified admin role required (FR-M5-01 / FR-M5-10)",
            code: "UNAUTHORIZED_ADMIN_ROLE",
          },
          { status: 403 }
        );
      }
    }

    // Strip any client-supplied role header, then attach the verified role
    // for server components.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.delete("x-admin-role");
    requestHeaders.set("x-admin-role", role);

    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
