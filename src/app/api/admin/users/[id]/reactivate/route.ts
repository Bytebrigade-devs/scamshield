import type { NextRequest } from "next/server";
import { moderateSubscription } from "@/lib/admin/moderation";

export const runtime = "nodejs";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return moderateSubscription(request, (await params).id, "reactivate");
}
