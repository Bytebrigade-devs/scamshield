import type { NextRequest } from "next/server";
import { adminResponse, denyAdminExport, isCrossOrigin, requireAdminStaff } from "@/lib/admin/request";
import { generateAdminCsv } from "@/lib/csv-export";
import { isPlan } from "@/lib/plans";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const statuses = new Set(["active", "trialing", "cancelled", "past_due", "suspended", "not_subscribed"]);
const unavailable = () => adminResponse({ error: "The user directory is unavailable." }, 502);

async function readDirectory(request: NextRequest, exporting: boolean) {
  const access = await requireAdminStaff(request);
  if (access.response) return access.response;
  if (exporting && access.role !== "admin") return denyAdminExport(access.db, "User directory");

  const params = new URL(request.url).searchParams;
  const search = (params.get("search") ?? "").trim();
  const plan = params.get("plan");
  const status = params.get("status");
  const page = params.get("page") ?? "1";
  if (search.length > 100 || /[\u0000-\u001f\u007f]/.test(search) ||
      (plan !== null && plan !== "none" && !isPlan(plan)) ||
      (status !== null && !statuses.has(status)) ||
      !/^[1-9][0-9]{0,3}$/.test(page)) {
    return adminResponse({ error: "Invalid directory filters or page." }, 400);
  }

  const pageNumber = Number(page);
  const pageSize = 50;
  try {
    const filters = { p_search: search, p_plan: plan, p_status: status };
    const { data, error } = exporting
      ? await access.db.rpc("m5_export_user_directory", filters)
      : await access.db.rpc("m5_user_directory", { ...filters, p_page: pageNumber });
    if (error?.code === "42501") return adminResponse({ error: "Verified role required." }, 403);
    if (exporting && error?.code === "54000") {
      return adminResponse({ error: "Narrow the filters to export at most 500 users." }, 413);
    }
    if (error || !Array.isArray(data)) return unavailable();

    const users = (exporting ? data : data.slice(0, pageSize)).map((row) => ({
      id: row.id,
      name: row.display_name,
      email: row.email,
      plan: row.plan,
      status: row.status,
      joinedAt: row.joined_at,
      renewsAt: row.renews_at,
    }));
    if (exporting) {
      const headers = ["ID", "Name", "Email", "Plan", "Status", "Joined", "Renews"];
      return new Response(generateAdminCsv(headers, users.map((user) => Object.values(user))), {
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="scamshield-user-directory.csv"',
        },
      });
    }
    return adminResponse({
      users,
      nextPage: data.length > pageSize && pageNumber < 9999 ? pageNumber + 1 : null,
    });
  } catch {
    return unavailable();
  }
}

export function GET(request: NextRequest) {
  return readDirectory(request, false);
}

export function POST(request: NextRequest) {
  if (isCrossOrigin(request)) {
    return adminResponse({ error: "Cross-origin directory exports are forbidden." }, 403);
  }
  return readDirectory(request, true);
}
