import { test } from "node:test";
import assert from "node:assert/strict";
import { createVaultKey, decryptVaultPayload, encryptVaultPayload } from "../src/features/vault/crypto.ts";

test("vault payload encrypts before storage and decrypts after unlock", async () => {
  const { key, salt } = await createVaultKey("fictional-test-passphrase-2026");
  const sample = { title: "Example account", username: "demo@example.test", password: "Fictional-Only!" };
  const context = { ownerId: "c2a3f728-0e7e-4ed6-94ed-0b6099ae05fc", recordId: "3d45d4ba-ce15-46b2-b707-e723dd7b26de" };
  const encrypted = await encryptVaultPayload(key, sample, salt, context);
  assert.equal(encrypted.ciphertext.includes(sample.password), false);
  assert.deepEqual(await decryptVaultPayload<typeof sample>(key, encrypted, context), sample);
});

test("tampered ciphertext is rejected by authenticated decryption", async () => {
  const { key, salt } = await createVaultKey("another-fictional-test-passphrase");
  const context = { ownerId: "c2a3f728-0e7e-4ed6-94ed-0b6099ae05fc", recordId: "3d45d4ba-ce15-46b2-b707-e723dd7b26de" };
  const encrypted = await encryptVaultPayload(key, { secret: "do not store plaintext" }, salt, context);
  const tampered = { ...encrypted, ciphertext: `${encrypted.ciphertext.slice(0, -2)}AA` };
  await assert.rejects(() => decryptVaultPayload(key, tampered, context));
});

test("item ciphertext cannot be moved to another owner or item id", async () => {
  const { key, salt } = await createVaultKey("another-fictional-test-passphrase");
  const context = { ownerId: "c2a3f728-0e7e-4ed6-94ed-0b6099ae05fc", recordId: "3d45d4ba-ce15-46b2-b707-e723dd7b26de" };
  const encrypted = await encryptVaultPayload(key, { secret: "bound to this row" }, salt, context);
  await assert.rejects(() => decryptVaultPayload(key, encrypted, { ...context, ownerId: "6d7f1d2c-0d12-4308-afed-f3e850e6ad77" }));
  await assert.rejects(() => decryptVaultPayload(key, encrypted, { ...context, recordId: "9e5214ad-d09d-4c79-9503-94a85291796b" }));
});
