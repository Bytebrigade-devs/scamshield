import type { NextRequest } from "next/server";
import { PLANS } from "@/lib/plans";
import { adminResponse, requireAdminStaff } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const unavailable = () => adminResponse({ error: "Subscriber count is unavailable." }, 502);

export async function GET(request: NextRequest) {
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;

  const days = new URL(request.url).searchParams.get("days");
  if (days !== null && !["7", "30", "90"].includes(days)) {
    return adminResponse({ error: "Invalid reporting window." }, 400);
  }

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

    const metrics = days === null ? null : await access.db.rpc("m5_product_metrics", { p_days: Number(days) });
    const product = metrics?.error ? null : metrics?.data;
    return adminResponse({
      ...(days === null ? {} : { product: {
        checker: product?.checker ?? null,
        billing: product?.billing ?? null,
      } }),
      activeSubscribers,
      activeSubscribersByPlan: { sentinel, guardian, aegis },
      mockMonthlyRevenueLkr,
      revenueBasis: "monthly_list_price",
    });
  } catch {
    return unavailable();
  }
}
