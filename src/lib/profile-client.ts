import { DEMO_MODE } from "./m2-mode";
import { getSupabase } from "./supabase";

export type Profile = {
  userId: string;
  firstName: string;
  lastName: string;
  displayName: string;
  createdAt: string | null;
};

/** Browser side of `GET /api/profile`. Backend mode only: the demo has no `profiles` rows to read. */
export async function profileRequest(): Promise<{ profile: Profile | null }> {
  if (DEMO_MODE) return { profile: null };
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("Log in to see your details.");
  const result = await fetch("/api/profile", {
    method: "GET",
    cache: "no-store",
    headers: { Authorization: `Bearer ${data.session.access_token}` },
  });
  const json = await result.json();
  if (!result.ok) throw new Error(json.error || "Your profile is unavailable. Please retry.");
  return json;
}
