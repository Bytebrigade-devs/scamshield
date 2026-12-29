import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { syncOnboardingHandoff } from "./m1-handoff-sync";

let client: SupabaseClient | null = null;

/** Browser-side Supabase client (anon key only; safe to expose). */
export function getSupabase(): SupabaseClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      throw new Error("Account service is not configured. Please contact the project administrator.");
    }
    client = createClient(url, key);
    // Mirror the verified access token into a cookie so server middleware can
    // authenticate admin requests. The cookie carries a token the server
    // verifies with Supabase — never a claimed role.
    client.auth.onAuthStateChange((_event, session) => {
      void syncOnboardingHandoff(session?.access_token);
      const secure = window.location.protocol === "https:" ? "; Secure" : "";
      if (session?.access_token) {
        document.cookie = `scamshield_access_token=${session.access_token}; path=/; SameSite=Lax${secure}`;
      } else {
        document.cookie = `scamshield_access_token=; path=/; Max-Age=0; SameSite=Lax${secure}`;
      }
    });
  }
  return client;
}
