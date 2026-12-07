import type { NextRequest } from "next/server";
import { PLANS } from "@/lib/plans";
import { adminResponse, requireAdminStaff } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const unavailable = () => adminResponse({ error: "Subscriber count is unavailable." }, 502);

export async function GET(request: NextRequest) {
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;

  try {
    const { data, error } = await access.db.rpc("m5_active_subscription_mix");
    if (error || !data) return unavailable();

    const { sentinel, guardian, aegis } = data;
    if (![sentinel, guardian, aegis].every((count) =>
      typeof count === "number" && Number.isSafeInteger(count) && count >= 0
    )) return unavailable();

    // Compare all tiers at their standard monthly list price across billing cycles.
    const activeSubscribers = sentinel + guardian + aegis;
    const mockMonthlyRevenueLkr =
      sentinel * PLANS.sentinel.price.monthly +
      guardian * PLANS.guardian.price.monthly +
      aegis * PLANS.aegis.price.monthly;

    if (!Number.isSafeInteger(activeSubscribers) || !Number.isSafeInteger(mockMonthlyRevenueLkr)) {
      return unavailable();
    }

    return adminResponse({
      activeSubscribers,
      activeSubscribersByPlan: { sentinel, guardian, aegis },
      mockMonthlyRevenueLkr,
      revenueBasis: "monthly_list_price",
    });
  } catch {
    return unavailable();
  }
}
