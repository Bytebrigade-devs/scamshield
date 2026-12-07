import type { NextRequest } from "next/server";
import { adminResponse, isCrossOrigin } from "@/lib/admin/request";
import { customerTickets } from "@/lib/admin/support";

export const runtime = "nodejs";

export function GET(request: NextRequest) {
  return customerTickets(request, false);
}

export function POST(request: NextRequest) {
  if (isCrossOrigin(request)) return adminResponse({ error: "Cross-origin submissions are forbidden." }, 403);
  return customerTickets(request, true);
}
