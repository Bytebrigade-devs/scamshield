import { NextResponse } from "next/server";
import { verifiedUser } from "@/lib/subscription-server";
import { isEncryptedVaultItemInput, toVaultItemInsert } from "@/features/vault/api-contract";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (value: unknown, status = 200) => NextResponse.json(value, {
  status,
  headers: { "Cache-Control": "no-store", "Pragma": "no-cache" },
});
const fail = (message: string, status: number) => json({ error: message }, status);
const PAGE_SIZE = 100;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type CipherRow = {
  id: string;
  ciphertext: string;
  nonce: string;
  vault_salt: string;
  kdf: "PBKDF2-SHA-256";
  kdf_iterations: number;
  key_version: 1;
  created_at: string;
  updated_at: string;
};

type AuthResult = {
  auth: NonNullable<Awaited<ReturnType<typeof verifiedUser>>> | null;
  response: NextResponse | null;
};

async function authFor(request: Request): Promise<AuthResult> {
  try {
    const auth = await verifiedUser(request);
    return auth ? { auth, response: null } : { auth: null, response: fail("Sign in required.", 401) };
  } catch {
    return { auth: null, response: fail("Vault service is not configured.", 503) };
  }
}

/** List only ciphertext. The user identity comes from the verified bearer token. */
export async function GET(request: Request) {
  const result = await authFor(request);
  if (!result.auth) return result.response!;
  const auth = result.auth;

  const after = new URL(request.url).searchParams.get("after");
  if (after !== null && !UUID_V4.test(after)) return fail("Invalid page cursor.", 400);

  const selection = auth.db
    .from("vault_items")
    .select("id, owner_id, ciphertext, nonce, vault_salt, kdf, kdf_iterations, key_version, created_at, updated_at")
    .eq("owner_id", auth.user.id);
  const pageQuery = (after ? selection.gt("id", after) : selection)
    .order("id", { ascending: true })
    .limit(PAGE_SIZE);
  const { data, error } = await pageQuery;
  if (error) return fail("Vault items could not be loaded.", 502);
  const rows = data as unknown as Array<CipherRow & { owner_id: string }> | null;
  if (!rows || rows.some((row) => row.owner_id !== auth.user.id)) {
    return fail("Vault access could not be verified.", 502);
  }
  const items: CipherRow[] = rows.map(({ owner_id: _ownerId, ...row }) => row);
  return json({ items, nextCursor: rows.length === PAGE_SIZE ? rows[rows.length - 1].id : null });
}

/** Create an encrypted row. Plaintext fields are not accepted by this endpoint. */
export async function POST(request: Request) {
  const result = await authFor(request);
  if (!result.auth) return result.response!;
  const auth = result.auth;
  let body: unknown;
  try { body = await request.json(); } catch { return fail("Invalid request body.", 400); }
  if (!isEncryptedVaultItemInput(body)) return fail("Only a valid encrypted vault item can be saved.", 400);

  const row = toVaultItemInsert(body, auth.user.id);
  const { data, error } = await auth.db.from("vault_items").insert(row).select("id, owner_id").single();
  if (error) return fail("Vault item could not be saved.", 502);
  if (data.owner_id !== auth.user.id) return fail("Vault access could not be verified.", 502);
  return json({ id: data.id }, 201);
}
