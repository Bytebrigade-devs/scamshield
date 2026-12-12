import { test } from "node:test";
import assert from "node:assert/strict";
import { createVaultItemPostHandler } from "../src/features/vault/vault-item-post.ts";

const validInput = {
  id: "c2a3f728-0e7e-4ed6-94ed-0b6099ae05fc",
  ciphertext: "AQID",
  nonce: "AAAAAAAAAAAAAAAA",
  salt: "AAAAAAAAAAAAAAAAAAAAAA==",
  kdf: "PBKDF2-SHA-256",
  iterations: 600_000,
  keyVersion: 1,
};

test("vault item POST rejects body owner_id and inserts only the verified session owner", async () => {
  const verifiedOwner = "6d7f1d2c-0d12-4308-afed-f3e850e6ad77";
  const attackerOwner = "9e5214ad-d09d-4c79-9503-94a85291796b";
  const captured: { row: Record<string, unknown> | null } = { row: null };
  const getInserted = (): Record<string, unknown> | null => captured.row;
  const handler = createVaultItemPostHandler(async () => ({
    auth: {
      ownerId: verifiedOwner,
      async insert(row) {
        captured.row = row;
        return { data: { id: row.id, ownerId: row.owner_id }, error: null };
      },
    },
  }));

  const forged = await handler(new Request("http://localhost/api/vault/items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...validInput, owner_id: attackerOwner }),
  }));
  assert.equal(forged.status, 400);
  assert.equal(captured.row, null);

  const accepted = await handler(new Request("http://localhost/api/vault/items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(validInput),
  }));
  assert.equal(accepted.status, 201);
  assert.equal(getInserted()?.owner_id, verifiedOwner);
  assert.notEqual(getInserted()?.owner_id, attackerOwner);
});
