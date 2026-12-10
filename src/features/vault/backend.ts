"use client";

import { getSupabase } from "@/lib/supabase";
import { createVaultKey, decryptVaultPayload, encryptVaultPayload, unlockVaultKey, type EncryptedVaultPayload } from "./crypto";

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

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error || !data.session?.access_token) throw new Error("Sign in to your ScamShield account first.");
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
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

/** Encrypted item repository. Caller must hold the unlocked key only in memory. */
export const vaultBackend = {
  async inspect(): Promise<{ salt: string | null; itemCount: number }> {
    const { items } = await request<{ items: CipherRow[] }>("/api/vault/items");
    if (!items.length) return { salt: null, itemCount: 0 };
    const salts = new Set(items.map((item) => item.vault_salt));
    if (salts.size !== 1) throw new Error("Vault records use different encryption settings. Please contact support.");
    return { salt: items[0].vault_salt, itemCount: items.length };
  },

  async unlock<T>(passphrase: string): Promise<{ key: CryptoKey; salt: string; records: Array<{ id: string; value: T }> }> {
    const { items } = await request<{ items: CipherRow[] }>("/api/vault/items");
    if (!items.length) throw new Error("This vault has no saved items yet. Set up a new vault first.");
    const salts = new Set(items.map((item) => item.vault_salt));
    if (salts.size !== 1) throw new Error("Vault records use different encryption settings. Please contact support.");
    const salt = items[0].vault_salt;
    const key = await unlockVaultKey(passphrase, salt);
    const records = await Promise.all(items.map(async (item) => ({
      id: item.id,
      value: await decryptVaultPayload<T>(key, {
        ciphertext: item.ciphertext,
        nonce: item.nonce,
        salt: item.vault_salt,
        kdf: item.kdf,
        iterations: item.kdf_iterations,
        keyVersion: item.key_version,
      }),
    })));
    return { key, salt, records };
  },

  async setup(passphrase: string) {
    return createVaultKey(passphrase);
  },

  async list<T>(key: CryptoKey): Promise<Array<{ id: string; value: T; createdAt: string; updatedAt: string }>> {
    const { items } = await request<{ items: CipherRow[] }>("/api/vault/items");
    return Promise.all(items.map(async (item) => ({
      id: item.id,
      value: await decryptVaultPayload<T>(key, {
        ciphertext: item.ciphertext,
        nonce: item.nonce,
        salt: item.vault_salt,
        kdf: item.kdf,
        iterations: item.kdf_iterations,
        keyVersion: item.key_version,
      }),
      createdAt: item.created_at,
      updatedAt: item.updated_at,
    })));
  },

  async create<T>(key: CryptoKey, salt: string, value: T, id = crypto.randomUUID()): Promise<string> {
    const encrypted = await encryptVaultPayload(key, value, salt);
    await request("/api/vault/items", { method: "POST", body: JSON.stringify({ id, ...encrypted }) });
    return id;
  },

  async update<T>(key: CryptoKey, salt: string, id: string, value: T): Promise<void> {
    const encrypted = await encryptVaultPayload(key, value, salt);
    await request(`/api/vault/items/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ id, ...encrypted }) });
  },

  async remove(id: string): Promise<void> {
    await request(`/api/vault/items/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
