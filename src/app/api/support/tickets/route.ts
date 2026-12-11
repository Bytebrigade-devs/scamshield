import type { NextRequest } from "next/server";
import { customerTickets } from "@/lib/admin/support";

export const runtime = "nodejs";

export function GET(request: NextRequest) {
  return customerTickets(request, false);
}

export function POST(request: NextRequest) {
  return customerTickets(request, true);
}
