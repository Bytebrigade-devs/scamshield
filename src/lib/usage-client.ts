import { DEMO_MODE } from "./m2-mode";
import { getSupabase } from "./supabase";
import type { AllowanceKind, WindowUsage } from "./usage-read";

export type Usage =
  | {
      available: true;
      asOf: string;
      daily: WindowUsage;
      allowance: { kind: AllowanceKind | null; usage: WindowUsage };
    }
  | { available: false; reason: string };

/** Browser side of `GET /api/usage`: the caller's own counters, read with their session token. */
export async function usageRequest(): Promise<{ usage: Usage }> {
  if (DEMO_MODE) return { usage: { available: false, reason: "demo" } };
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("Log in to see your check usage.");
  const result = await fetch("/api/usage", {
    method: "GET",
    cache: "no-store",
    headers: { Authorization: `Bearer ${data.session.access_token}` },
  });
  const json = await result.json();
  if (!result.ok) throw new Error(json.error || "Your check usage is unavailable. Please retry.");
  return json;
}
