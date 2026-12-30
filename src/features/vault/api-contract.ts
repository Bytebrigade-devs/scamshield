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
export type VaultMetaInput = { salt: string; verifier: string; verifierNonce: string; keyVersion: 1 };
export type VaultMetaInsert = {
  owner_id: string;
  vault_salt: string;
  verifier: string;
  verifier_nonce: string;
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

export function isVaultMetaInput(value: unknown): value is VaultMetaInput {
  if (!value || typeof value !== "object") return false;
  const meta = value as Record<string, unknown>;
  const allowed = ["salt", "verifier", "verifierNonce", "keyVersion"];
  return Object.keys(meta).every((key) => allowed.includes(key)) && allowed.every((key) => key in meta)
    && typeof meta.salt === "string" && /^[A-Za-z0-9+/]{22}==$/.test(meta.salt)
    && typeof meta.verifier === "string" && meta.verifier.length >= 24 && meta.verifier.length <= 1024
    && /^[A-Za-z0-9+/]+={0,2}$/.test(meta.verifier)
    && typeof meta.verifierNonce === "string" && /^[A-Za-z0-9+/]{16}$/.test(meta.verifierNonce)
    && meta.keyVersion === 1;
}

/** The owner always comes from the server-verified session, never the JSON input. */
export function toVaultMetaInsert(input: VaultMetaInput, ownerId: string): VaultMetaInsert {
  return {
    owner_id: ownerId,
    vault_salt: input.salt,
    verifier: input.verifier,
    verifier_nonce: input.verifierNonce,
    key_version: input.keyVersion,
  };
}
