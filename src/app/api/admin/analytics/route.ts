import type { NextRequest } from "next/server";
import { adminResponse, denyAdminExport, isCrossOrigin, requireAdminStaff } from "@/lib/admin/request";
import { generateAdminCsv } from "@/lib/csv-export";
import { PLANS } from "@/lib/plans";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SignupReport = {
  signupCount: number;
  asOf: string;
  buckets: { startAt: string; endAt: string; count: number }[];
  statuses: Record<string, number>;
};

async function report(request: NextRequest, exporting: boolean) {
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;
  if (exporting && access.role !== "admin") return denyAdminExport(access.db, "Overview");

  const days = new URL(request.url).searchParams.get("days") ?? "30";
  if (!["7", "30", "90"].includes(days)) {
    return adminResponse({ error: "Choose a 7, 30 or 90 day window." }, 400);
  }

  const unavailable = () => adminResponse({ error: "Signup report is unavailable." }, 502);
  try {
    const { data, error } = await access.db.rpc(
      exporting ? "m5_export_overview" : "m5_signup_report", { p_days: Number(days) },
    );
    if (error?.code === "42501") return adminResponse({ error: "Verified staff role required." }, 403);
    if (error || !data) return unavailable();

    const signups: SignupReport = exporting ? data.signups : data;
    if (!signups || !Number.isSafeInteger(signups.signupCount) || signups.signupCount < 0 ||
        !Array.isArray(signups.buckets) || !signups.statuses || typeof signups.asOf !== "string") {
      return unavailable();
    }
    if (!exporting) return adminResponse({ ...signups, days: Number(days) });

    const subscriptions = Object.values(PLANS).map((plan) => {
      const count = data.subscriptions?.[plan.id];
      if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid subscription count");
      return ["Estimated monthly revenue", plan.name, "", signups.asOf,
        String(count), String(plan.price.monthly), String(count * plan.price.monthly), "Monthly list price"];
    });
    const csv = generateAdminCsv(
      ["Report", "Group", "Start", "End / As of", "Count", "Monthly list price (LKR)", "Estimate (LKR)", "Basis"],
      [
        ["Signups total", `Last ${days} days`, signups.buckets[0]?.startAt ?? "", signups.asOf,
          String(signups.signupCount), "", "", "Registered customer accounts (staff excluded) · Asia/Colombo"],
        ...signups.buckets.map((bucket) => [
          "Signup period", "", bucket.startAt, bucket.endAt, String(bucket.count), "", "", "Registered customer accounts (staff excluded) · Asia/Colombo",
        ]),
        ...Object.entries(signups.statuses).map(([status, count]) => [
          "Signups by current subscription status", status, signups.buckets[0]?.startAt ?? "", signups.asOf,
          String(count), "", "", "Registered customer accounts (staff excluded) · current recorded status",
        ]),
        ...subscriptions,
        ["Estimated monthly revenue", "Total", "", signups.asOf, "", "",
          String(subscriptions.reduce((sum, row) => sum + Number(row[6]), 0)), "Monthly list price"],
      ],
    );
    return new Response(csv, { headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="scamshield-overview.csv"',
    } });
  } catch {
    return unavailable();
  }
}

export function GET(request: NextRequest) {
  return report(request, false);
}

export function POST(request: NextRequest) {
  if (isCrossOrigin(request)) return adminResponse({ error: "Cross-origin exports are forbidden." }, 403);
  return report(request, true);
}
