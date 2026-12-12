import { NextResponse } from "next/server";
import { verifiedUser } from "@/lib/subscription-server";
import { isVaultMetaInput, toVaultMetaInsert } from "@/features/vault/api-contract";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (value: unknown, status = 200) => NextResponse.json(value, {
  status,
  headers: { "Cache-Control": "no-store", "Pragma": "no-cache" },
});

async function authenticate(request: Request) {
  try {
    const auth = await verifiedUser(request);
    return auth ? { auth, response: null } : { auth: null, response: json({ error: "Sign in required." }, 401) };
  } catch {
    return { auth: null, response: json({ error: "Vault service is not configured." }, 503) };
  }
}

/** The single metadata row makes vault setup independent of saved-item count. */
export async function GET(request: Request) {
  const result = await authenticate(request);
  if (!result.auth) return result.response!;
  const { data, error } = await result.auth.db.from("vault_meta")
    .select("vault_salt, verifier, verifier_nonce, key_version")
    .eq("owner_id", result.auth.user.id)
    .maybeSingle();
  if (error) return json({ error: "Vault metadata could not be loaded." }, 502);
  if (!data) return json({ metadata: null });
  if (data.key_version !== 1) return json({ error: "This vault version is not supported." }, 409);
  return json({ metadata: {
    salt: data.vault_salt,
    verifier: data.verifier,
    verifierNonce: data.verifier_nonce,
    keyVersion: data.key_version,
  } });
}

/** Create the one vault metadata row; uniqueness resolves simultaneous setup attempts. */
export async function POST(request: Request) {
  const result = await authenticate(request);
  if (!result.auth) return result.response!;
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  if (!isVaultMetaInput(body)) return json({ error: "Invalid vault setup data." }, 400);

  const row = toVaultMetaInsert(body, result.auth.user.id);
  const { error } = await result.auth.db.from("vault_meta").insert(row).select("owner_id").single();
  if (error?.code === "23505") return json({ error: "A vault already exists for this account. Unlock it instead." }, 409);
  if (error) return json({ error: "Vault setup could not be saved." }, 502);
  return json({ created: true }, 201);
}
