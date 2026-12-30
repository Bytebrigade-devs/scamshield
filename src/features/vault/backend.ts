"use client";

import { getSupabase } from "@/lib/supabase";
import { createVaultKey, decryptVaultPayload, encryptVaultPayload, unlockVaultKey, type EncryptedVaultPayload } from "./crypto";

type VaultSession = { accessToken: string; ownerId: string };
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
type VaultMeta = { salt: string; verifier: string; verifierNonce: string; keyVersion: 1 };
const PAGE_SIZE = 100;
const VERIFIER_RECORD_ID = "vault-meta-verifier-v1";
const VERIFIER_TEXT = "SCAMSHIELD-VAULT-VERIFIER-V1";

async function currentSession(): Promise<VaultSession> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error || !data.session?.access_token || !data.session.user.id) {
    throw new Error("Sign in to your ScamShield account first.");
  }
  return { accessToken: data.session.access_token, ownerId: data.session.user.id };
}

async function request<T>(url: string, init?: RequestInit, session?: VaultSession): Promise<T> {
  const current = session ?? await currentSession();
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${current.accessToken}`,
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? "Vault service request failed.");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

/** Read every page for one authenticated account without silently truncating a vault. */
async function fetchCipherRows(session: VaultSession): Promise<CipherRow[]> {
  const rows: CipherRow[] = [];
  let cursor: string | null = null;
  const seenCursors = new Set<string>();

  while (true) {
    const query = cursor ? `?after=${encodeURIComponent(cursor)}` : "";
    const page: { items: CipherRow[]; nextCursor: string | null } = await request(
      `/api/vault/items${query}`,
      undefined,
      session,
    );
    if (!Array.isArray(page.items) || (page.nextCursor !== null && typeof page.nextCursor !== "string")) {
      throw new Error("Vault service returned an invalid page.");
    }
    rows.push(...page.items);
    if (!page.nextCursor) return rows;
    if (seenCursors.has(page.nextCursor) || page.items.length !== PAGE_SIZE) {
      throw new Error("Vault service returned an incomplete page sequence.");
    }
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
  }
}

function encryptedRowPayload(item: CipherRow): EncryptedVaultPayload {
  return {
    ciphertext: item.ciphertext,
    nonce: item.nonce,
    salt: item.vault_salt,
    kdf: item.kdf,
    iterations: item.kdf_iterations,
    keyVersion: item.key_version,
  };
}

/** Encrypted item repository. The owner used for AAD is the live session subject. */
export const vaultBackend = {
  async inspect(): Promise<{ exists: boolean }> {
    const result = await request<{ metadata: VaultMeta | null }>("/api/vault/meta");
    if (!result || !("metadata" in result)) throw new Error("Vault service returned invalid metadata.");
    const { metadata } = result;
    return { exists: metadata !== null };
  },

  async unlock<T>(passphrase: string): Promise<{ key: CryptoKey; salt: string; records: Array<{ id: string; value: T; createdAt: string; updatedAt: string }> }> {
    const session = await currentSession();
    const { metadata } = await request<{ metadata: VaultMeta | null }>("/api/vault/meta", undefined, session);
    if (!metadata) throw new Error("No vault is set up for this account. Create one first.");
    if (metadata.keyVersion !== 1) throw new Error("This vault version is not supported.");

    const key = await unlockVaultKey(passphrase, metadata.salt);
    let proof: string;
    try {
      proof = await decryptVaultPayload<string>(key, {
        ciphertext: metadata.verifier,
        nonce: metadata.verifierNonce,
        salt: metadata.salt,
        kdf: "PBKDF2-SHA-256",
        iterations: 600_000,
        keyVersion: metadata.keyVersion,
      }, { ownerId: session.ownerId, recordId: VERIFIER_RECORD_ID });
    } catch {
      throw new Error("Incorrect vault passphrase.");
    }
    if (proof !== VERIFIER_TEXT) throw new Error("Incorrect vault passphrase.");

    const items = await fetchCipherRows(session);
    if (items.some((item) => item.vault_salt !== metadata.salt)) {
      throw new Error("Saved items do not match this vault's encryption settings.");
    }
    try {
      const records = await Promise.all(items.map(async (item) => ({
        id: item.id,
        value: await decryptVaultPayload<T>(key, encryptedRowPayload(item), {
          ownerId: session.ownerId,
          recordId: item.id,
        }),
        createdAt: item.created_at,
        updatedAt: item.updated_at,
      })));
      return { key, salt: metadata.salt, records };
    } catch {
      throw new Error("The passphrase was verified, but a saved vault item could not be opened.");
    }
  },

  async setup(passphrase: string) {
    const session = await currentSession();
    const { key, salt } = await createVaultKey(passphrase);
    const verifier = await encryptVaultPayload(key, VERIFIER_TEXT, salt, {
      ownerId: session.ownerId,
      recordId: VERIFIER_RECORD_ID,
    });
    await request("/api/vault/meta", {
      method: "POST",
      body: JSON.stringify({
        salt,
        verifier: verifier.ciphertext,
        verifierNonce: verifier.nonce,
        keyVersion: verifier.keyVersion,
      }),
    }, session);
    return { key, salt };
  },

  async list<T>(key: CryptoKey): Promise<Array<{ id: string; value: T; createdAt: string; updatedAt: string }>> {
    const session = await currentSession();
    const items = await fetchCipherRows(session);
    return Promise.all(items.map(async (item) => ({
      id: item.id,
      value: await decryptVaultPayload<T>(key, encryptedRowPayload(item), {
        ownerId: session.ownerId,
        recordId: item.id,
      }),
      createdAt: item.created_at,
      updatedAt: item.updated_at,
    })));
  },

  async create<T>(key: CryptoKey, salt: string, value: T, id = crypto.randomUUID()): Promise<string> {
    const session = await currentSession();
    const encrypted = await encryptVaultPayload(key, value, salt, { ownerId: session.ownerId, recordId: id });
    await request("/api/vault/items", { method: "POST", body: JSON.stringify({ id, ...encrypted }) }, session);
    return id;
  },

  async update<T>(key: CryptoKey, salt: string, id: string, value: T): Promise<void> {
    const session = await currentSession();
    const encrypted = await encryptVaultPayload(key, value, salt, { ownerId: session.ownerId, recordId: id });
    await request(`/api/vault/items/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ id, ...encrypted }) }, session);
  },

  async remove(id: string): Promise<void> {
    await request(`/api/vault/items/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
