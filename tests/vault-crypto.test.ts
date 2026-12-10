import { test } from "node:test";
import assert from "node:assert/strict";
import { createVaultKey, decryptVaultPayload, encryptVaultPayload } from "../src/features/vault/crypto.ts";

test("vault payload encrypts before storage and decrypts after unlock", async () => {
  const { key, salt } = await createVaultKey("fictional-test-passphrase-2026");
  const sample = { title: "Example account", username: "demo@example.test", password: "Fictional-Only!" };
  const encrypted = await encryptVaultPayload(key, sample, salt);
  assert.equal(encrypted.ciphertext.includes(sample.password), false);
  assert.deepEqual(await decryptVaultPayload<typeof sample>(key, encrypted), sample);
});

test("tampered ciphertext is rejected by authenticated decryption", async () => {
  const { key, salt } = await createVaultKey("another-fictional-test-passphrase");
  const encrypted = await encryptVaultPayload(key, { secret: "do not store plaintext" }, salt);
  const tampered = { ...encrypted, ciphertext: `${encrypted.ciphertext.slice(0, -2)}AA` };
  await assert.rejects(() => decryptVaultPayload(key, tampered));
});
