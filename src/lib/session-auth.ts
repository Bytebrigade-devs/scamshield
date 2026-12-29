import { verifiedUser } from "./subscription-server";
import { extractSessionToken } from "./session-request";

export { extractSessionToken, isSameOriginRequest, readCookieValue } from "./session-request";

/**
 * Resolve the verified Supabase caller from either `Authorization: Bearer <jwt>`
 * or the same-origin `scamshield_access_token` cookie mirrored by `src/lib/supabase.ts`.
 */
export async function verifiedSessionUser(request: Request) {
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (bearer) return verifiedUser(request);

  const cookieToken = extractSessionToken(request);
  if (!cookieToken) return null;

  const headers = new Headers(request.headers);
  headers.set("authorization", `Bearer ${cookieToken}`);
  return verifiedUser(new Request(request.url, { headers }));
}
