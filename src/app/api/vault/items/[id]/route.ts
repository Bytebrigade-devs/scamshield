import { NextResponse } from "next/server";
import { verifiedUser } from "@/lib/subscription-server";
import type { EncryptedVaultPayload } from "@/features/vault/crypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (value: unknown, status = 200) => NextResponse.json(value, {
  status,
  headers: { "Cache-Control": "no-store", "Pragma": "no-cache" },
});

type EncryptedInput = EncryptedVaultPayload & { id: string };
function validInput(value: unknown, id: string): value is EncryptedInput {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return item.id === id && typeof item.ciphertext === "string" && item.ciphertext.length > 0 && item.ciphertext.length <= 1_000_000
    && /^[A-Za-z0-9+/]+={0,2}$/.test(item.ciphertext)
    && typeof item.nonce === "string" && /^[A-Za-z0-9+/]{16}$/.test(item.nonce)
    && typeof item.salt === "string" && /^[A-Za-z0-9+/]{22}==$/.test(item.salt)
    && item.kdf === "PBKDF2-SHA-256" && item.iterations === 600_000 && item.keyVersion === 1;
}

async function resolveId(context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

type AuthResult = {
  auth: NonNullable<Awaited<ReturnType<typeof verifiedUser>>> | null;
  response: NextResponse | null;
};

async function verified(request: Request): Promise<AuthResult> {
  try {
    const auth = await verifiedUser(request);
    return auth ? { auth, response: null } : { auth: null, response: json({ error: "Sign in required." }, 401) };
  } catch {
    return { auth: null, response: json({ error: "Vault service is not configured." }, 503) };
  }
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const result = await verified(request);
  if (!result.auth) return result.response!;
  const id = await resolveId(context);
  if (!id) return json({ error: "Invalid item id." }, 400);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  if (!validInput(body, id)) return json({ error: "Only a valid encrypted vault item can be saved." }, 400);

  const { data, error } = await result.auth.db.from("vault_items").update({
    ciphertext: body.ciphertext,
    nonce: body.nonce,
    vault_salt: body.salt,
    kdf: body.kdf,
    kdf_iterations: body.iterations,
    key_version: body.keyVersion,
    updated_at: new Date().toISOString(),
  }).eq("id", id).select("id, owner_id").maybeSingle();
  if (error) return json({ error: "Vault item could not be updated." }, 502);
  if (!data) return json({ error: "Vault item not found." }, 404);
  if (data.owner_id !== result.auth.user.id) return json({ error: "Vault access could not be verified." }, 502);
  return json({ id: data.id });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const result = await verified(request);
  if (!result.auth) return result.response!;
  const id = await resolveId(context);
  if (!id) return json({ error: "Invalid item id." }, 400);
  const { data, error } = await result.auth.db.from("vault_items").delete().eq("id", id).select("id, owner_id").maybeSingle();
  if (error) return json({ error: "Vault item could not be deleted." }, 502);
  if (!data) return json({ error: "Vault item not found." }, 404);
  if (data.owner_id !== result.auth.user.id) return json({ error: "Vault access could not be verified." }, 502);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
