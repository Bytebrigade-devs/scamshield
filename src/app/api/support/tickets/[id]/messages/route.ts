import type { NextRequest } from "next/server";
import { supportThread } from "@/lib/admin/support";

export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return supportThread(request, (await params).id, false, false);
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return supportThread(request, (await params).id, false, true);
}
