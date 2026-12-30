const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export type EncryptedVaultPayload = {
  ciphertext: string;
  nonce: string;
  salt: string;
  kdf: "PBKDF2-SHA-256";
  iterations: number;
  keyVersion: 1;
};
export type VaultAadContext = { ownerId: string; recordId: string };

const KDF_ITERATIONS = 600_000;
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toBase64(bytes: Uint8Array): string {
  let output = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    output += BASE64[a >> 2];
    output += BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    output += b === undefined ? "=" : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    output += c === undefined ? "=" : BASE64[c & 63];
  }
  return output;
}

function fromBase64(value: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error("Encrypted vault data is malformed.");
  }
  const output: number[] = [];
  for (let i = 0; i < value.length; i += 4) {
    const a = BASE64.indexOf(value[i]);
    const b = BASE64.indexOf(value[i + 1]);
    const c = value[i + 2] === "=" ? 0 : BASE64.indexOf(value[i + 2]);
    const d = value[i + 3] === "=" ? 0 : BASE64.indexOf(value[i + 3]);
    output.push((a << 2) | (b >> 4));
    if (value[i + 2] !== "=") output.push(((b & 15) << 4) | (c >> 2));
    if (value[i + 3] !== "=") output.push(((c & 3) << 6) | d);
  }
  return new Uint8Array(output);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function requireCrypto(): Crypto {
  if (!globalThis.crypto?.subtle || !globalThis.crypto.getRandomValues) {
    throw new Error("Secure encryption requires a modern browser with Web Crypto support.");
  }
  return globalThis.crypto;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  if (passphrase.length < 12 || passphrase.length > 1024) {
    throw new Error("Choose a vault passphrase between 12 and 1,024 characters.");
  }
  const crypto = requireCrypto();
  const material = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: toArrayBuffer(salt), iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function associatedData(context: VaultAadContext): Uint8Array {
  if (!context.ownerId || !context.recordId) throw new Error("Vault encryption context is missing.");
  return encoder.encode(`scamshield-vault-v1\0${context.ownerId}\0${context.recordId}`);
}

/** Derive and keep this key in memory only. Clear references on vault lock. */
export async function createVaultKey(passphrase: string): Promise<{ key: CryptoKey; salt: string }> {
  const crypto = requireCrypto();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(passphrase, salt, KDF_ITERATIONS), salt: toBase64(salt) };
}

export async function unlockVaultKey(passphrase: string, salt: string): Promise<CryptoKey> {
  return deriveKey(passphrase, fromBase64(salt), KDF_ITERATIONS);
}

export async function encryptVaultPayload(key: CryptoKey, value: unknown, salt: string, context: VaultAadContext): Promise<EncryptedVaultPayload> {
  const crypto = requireCrypto();
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cleartext = encoder.encode(JSON.stringify(value));
  let encrypted: ArrayBuffer;
  try {
    encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: toArrayBuffer(associatedData(context)) }, key, cleartext);
  } finally {
    cleartext.fill(0);
  }
  return {
    ciphertext: toBase64(new Uint8Array(encrypted)),
    nonce: toBase64(nonce),
    salt,
    kdf: "PBKDF2-SHA-256",
    iterations: KDF_ITERATIONS,
    keyVersion: 1,
  };
}

export async function decryptVaultPayload<T>(key: CryptoKey, payload: EncryptedVaultPayload, context: VaultAadContext): Promise<T> {
  if (payload.keyVersion !== 1 || payload.kdf !== "PBKDF2-SHA-256" || payload.iterations !== KDF_ITERATIONS) {
    throw new Error("This vault encryption version is not supported.");
  }
  const cleartext = await requireCrypto().subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(fromBase64(payload.nonce)), additionalData: toArrayBuffer(associatedData(context)) },
    key,
    toArrayBuffer(fromBase64(payload.ciphertext)),
  );
  const bytes = new Uint8Array(cleartext);
  try {
    return JSON.parse(decoder.decode(bytes)) as T;
  } finally {
    bytes.fill(0);
  }
}
