import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Intercept all /admin routes
  if (pathname.startsWith("/admin") || pathname.startsWith("/api/admin")) {
    const roleCookie = request.cookies.get("scamshield_admin_role")?.value;
    const roleHeader = request.headers.get("x-admin-role");
    const role = roleHeader || roleCookie || "none";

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

    // Attach verified role to request headers for server components
    const requestHeaders = new Headers(request.headers);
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
