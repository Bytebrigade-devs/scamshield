import type { EncryptedVaultPayload } from "./crypto";

export type EncryptedVaultItemInput = EncryptedVaultPayload & { id: string };
export type VaultItemInsert = {
  id: string;
  owner_id: string;
  ciphertext: string;
  nonce: string;
  vault_salt: string;
  kdf: "PBKDF2-SHA-256";
  kdf_iterations: number;
  key_version: 1;
};

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isEncryptedVaultItemInput(value: unknown, expectedId?: string): value is EncryptedVaultItemInput {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const allowed = ["id", "ciphertext", "nonce", "salt", "kdf", "iterations", "keyVersion"];
  return Object.keys(item).every((key) => allowed.includes(key)) && allowed.every((key) => key in item)
    && typeof item.id === "string" && UUID_V4.test(item.id) && (!expectedId || item.id === expectedId)
    && typeof item.ciphertext === "string" && item.ciphertext.length > 0 && item.ciphertext.length <= 1_000_000
    && /^[A-Za-z0-9+/]+={0,2}$/.test(item.ciphertext)
    && typeof item.nonce === "string" && /^[A-Za-z0-9+/]{16}$/.test(item.nonce)
    && typeof item.salt === "string" && /^[A-Za-z0-9+/]{22}==$/.test(item.salt)
    && item.kdf === "PBKDF2-SHA-256" && item.iterations === 600_000 && item.keyVersion === 1;
}

/** Explicitly translate the public JSON contract to the SQL column names. */
export function toVaultItemInsert(input: EncryptedVaultItemInput, ownerId: string): VaultItemInsert {
  return {
    id: input.id,
    owner_id: ownerId,
    ciphertext: input.ciphertext,
    nonce: input.nonce,
    vault_salt: input.salt,
    kdf: input.kdf,
    kdf_iterations: input.iterations,
    key_version: input.keyVersion,
  };
}

export function toVaultItemUpdate(input: EncryptedVaultItemInput) {
  return {
    ciphertext: input.ciphertext,
    nonce: input.nonce,
    vault_salt: input.salt,
    kdf: input.kdf,
    kdf_iterations: input.iterations,
    key_version: input.keyVersion,
  };
}
