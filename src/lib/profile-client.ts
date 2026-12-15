import { DEMO_MODE } from "./m2-mode";
import { getSupabase } from "./supabase";

export type Profile = {
  userId: string;
  firstName: string;
  lastName: string;
  displayName: string;
  createdAt: string | null;
};

/** One authorised call to `/api/profile`; the token comes from the session, never from a caller argument. */
async function request(init: { method: "GET" } | { method: "PATCH"; body: Record<string, string> }): Promise<{ profile: Profile | null }> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("Log in to see your details.");
  const authorization = { Authorization: `Bearer ${data.session.access_token}` };
  const payload: RequestInit = init.method === "GET"
    ? { method: "GET", cache: "no-store", headers: authorization }
    : {
        method: "PATCH",
        cache: "no-store",
        headers: { ...authorization, "Content-Type": "application/json" },
        body: JSON.stringify(init.body),
      };
  const result = await fetch("/api/profile", payload);
  const json = await result.json();
  if (!result.ok) throw new Error(json.error || "Your profile is unavailable. Please retry.");
  return json;
}

/** Browser side of `GET /api/profile`. Backend mode only: the demo has no `profiles` rows to read. */
export async function profileRequest(): Promise<{ profile: Profile | null }> {
  if (DEMO_MODE) return { profile: null };
  return request({ method: "GET" });
}

/** Save the signed-in user's own name. Refused by the route when both fields are blank. */
export async function updateProfileName(firstName: string, lastName: string): Promise<{ profile: Profile | null }> {
  if (DEMO_MODE) throw new Error("Account details are not editable in demo mode.");
  return request({ method: "PATCH", body: { firstName, lastName } });
}
