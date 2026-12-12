import { test } from "node:test";
import assert from "node:assert/strict";
import { isEncryptedVaultItemInput, isVaultMetaInput, toVaultItemInsert, toVaultItemUpdate, toVaultMetaInsert } from "../src/features/vault/api-contract.ts";

const input = {
  id: "c2a3f728-0e7e-4ed6-94ed-0b6099ae05fc",
  ciphertext: "AQID",
  nonce: "AAAAAAAAAAAAAAAA",
  salt: "AAAAAAAAAAAAAAAAAAAAAA==",
  kdf: "PBKDF2-SHA-256" as const,
  iterations: 600_000,
  keyVersion: 1 as const,
};

test("create accepts the camelCase encrypted API shape and maps it to SQL columns", () => {
  assert.equal(isEncryptedVaultItemInput(input), true);
  assert.deepEqual(toVaultItemInsert(input, "user-123"), {
    id: input.id,
    owner_id: "user-123",
    ciphertext: input.ciphertext,
    nonce: input.nonce,
    vault_salt: input.salt,
    kdf: input.kdf,
    kdf_iterations: input.iterations,
    key_version: input.keyVersion,
  });
});

test("update maps the same public payload to database column names", () => {
  assert.deepEqual(toVaultItemUpdate(input), {
    ciphertext: input.ciphertext,
    nonce: input.nonce,
    vault_salt: input.salt,
    kdf: input.kdf,
    kdf_iterations: input.iterations,
    key_version: input.keyVersion,
  });
});

test("payload validation rejects database-only names, invalid ids and unsupported crypto settings", () => {
  const databaseShape = { ...input, vault_salt: input.salt, kdf_iterations: input.iterations, key_version: input.keyVersion } as Record<string, unknown>;
  delete databaseShape.salt;
  delete databaseShape.iterations;
  delete databaseShape.keyVersion;
  assert.equal(isEncryptedVaultItemInput(databaseShape), false);
  assert.equal(isEncryptedVaultItemInput({ ...input, id: "not-a-uuid" }), false);
  assert.equal(isEncryptedVaultItemInput({ ...input, iterations: 100_000 }), false);
  assert.equal(isEncryptedVaultItemInput(input, "00000000-0000-4000-8000-000000000000"), false);
  assert.equal(isEncryptedVaultItemInput({ ...input, password: "plaintext must not be accepted" }), false);
  assert.equal(isEncryptedVaultItemInput({ ...input, owner_id: "attacker-user-id" }), false);
});

test("vault metadata contract binds its owner from the verified server identity", () => {
  const setup = { salt: input.salt, verifier: "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHA==", verifierNonce: input.nonce, keyVersion: 1 as const };
  assert.equal(isVaultMetaInput(setup), true);
  assert.equal(isVaultMetaInput({ ...setup, owner_id: "attacker-user-id" }), false);
  assert.deepEqual(toVaultMetaInsert(setup, "verified-user-id"), {
    owner_id: "verified-user-id",
    vault_salt: setup.salt,
    verifier: setup.verifier,
    verifier_nonce: setup.verifierNonce,
    key_version: 1,
  });
});
