import type { NextRequest } from "next/server";
import { adminResponse, requireAdminStaff } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;

  const days = new URL(request.url).searchParams.get("days") ?? "30";
  if (!["7", "30", "90"].includes(days)) {
    return adminResponse({ error: "Choose a 7, 30 or 90 day window." }, 400);
  }

  const unavailable = () => adminResponse({ error: "Signup count is unavailable." }, 502);
  try {
    const { data, error } = await access.db.rpc("m5_signup_count", { p_days: Number(days) });
    if (error?.code === "42501") return adminResponse({ error: "Verified staff role required." }, 403);
    if (error || typeof data !== "number" || !Number.isSafeInteger(data) || data < 0) return unavailable();
    return adminResponse({ signupCount: data, days: Number(days) });
  } catch {
    return unavailable();
  }
}
