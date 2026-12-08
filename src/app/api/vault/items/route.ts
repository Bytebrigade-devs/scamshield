import { NextResponse } from "next/server";
import { verifiedUser } from "@/lib/subscription-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (value: unknown, status = 200) => NextResponse.json(value, {
  status,
  headers: { "Cache-Control": "no-store", "Pragma": "no-cache" },
});
const fail = (message: string, status: number) => json({ error: message }, status);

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

function isEncryptedInput(value: unknown): value is Omit<CipherRow, "created_at" | "updated_at"> {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id)
    && typeof item.ciphertext === "string" && item.ciphertext.length > 0 && item.ciphertext.length <= 1_000_000
    && /^[A-Za-z0-9+/]+={0,2}$/.test(item.ciphertext)
    && typeof item.nonce === "string" && /^[A-Za-z0-9+/]{16}$/.test(item.nonce)
    && typeof item.vault_salt === "string" && /^[A-Za-z0-9+/]{22}==$/.test(item.vault_salt)
    && item.kdf === "PBKDF2-SHA-256" && item.kdf_iterations === 600_000 && item.key_version === 1;
}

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

  const { data, error } = await result.auth.db
    .from("vault_items")
    .select("id, owner_id, ciphertext, nonce, vault_salt, kdf, kdf_iterations, key_version, created_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(500);
  if (error) return fail("Vault items could not be loaded.", 502);
  if (!data || data.some((row) => row.owner_id !== result.auth.user.id)) {
    return fail("Vault access could not be verified.", 502);
  }
  const items: CipherRow[] = data.map(({ owner_id: _ownerId, ...row }) => row as CipherRow);
  return json({ items });
}

/** Create an encrypted row. Plaintext fields are not accepted by this endpoint. */
export async function POST(request: Request) {
  const result = await authFor(request);
  if (!result.auth) return result.response!;
  let body: unknown;
  try { body = await request.json(); } catch { return fail("Invalid request body.", 400); }
  if (!isEncryptedInput(body)) return fail("Only a valid encrypted vault item can be saved.", 400);

  const { data, error } = await result.auth.db.from("vault_items").insert({
    id: body.id,
    ciphertext: body.ciphertext,
    nonce: body.nonce,
    vault_salt: body.salt,
    kdf: body.kdf,
    kdf_iterations: body.iterations,
    key_version: body.keyVersion,
    owner_id: result.auth.user.id,
  }).select("id, owner_id").single();
  if (error) return fail("Vault item could not be saved.", 502);
  if (data.owner_id !== result.auth.user.id) return fail("Vault access could not be verified.", 502);
  return json({ id: data.id }, 201);
}
