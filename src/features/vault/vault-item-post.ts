import { isEncryptedVaultItemInput, toVaultItemInsert, type VaultItemInsert } from "./api-contract.ts";

type InsertOutcome = {
  data: { id: string; ownerId: string } | null;
  error: { code?: string; details?: string | null } | null;
};
type VerifiedVaultUser = { ownerId: string; insert: (row: VaultItemInsert) => Promise<InsertOutcome> };
type VerifyResult = { auth: VerifiedVaultUser } | { response: Response };
type VerifyUser = (request: Request) => Promise<VerifyResult>;

const json = (value: unknown, status = 200) => Response.json(value, {
  status,
  headers: { "Cache-Control": "no-store", "Pragma": "no-cache" },
});

/** POST handler factory lets the actual route be exercised with a verified test identity. */
export function createVaultItemPostHandler(verifyUser: VerifyUser) {
  return async function POST(request: Request) {
    let verification: VerifyResult;
    try {
      verification = await verifyUser(request);
    } catch {
      return json({ error: "Vault service is not configured." }, 503);
    }
    if ("response" in verification) return verification.response;
    const auth = verification.auth;

    let body: unknown;
    try { body = await request.json(); } catch { return json({ error: "Invalid request body." }, 400); }
    if (!isEncryptedVaultItemInput(body)) return json({ error: "Only a valid encrypted vault item can be saved." }, 400);

    const row = toVaultItemInsert(body, auth.ownerId);
    const { data, error } = await auth.insert(row);
    if (error?.code === "23505") return json({ error: "An item with this id already exists." }, 409);
    if (error?.code === "P0001" && error.details?.includes("VAULT_ITEM_LIMIT")) {
      return json({ error: "Your vault has reached its item limit. Delete an item before adding another." }, 409);
    }
    if (error || !data) return json({ error: "Vault item could not be saved." }, 502);
    if (data.ownerId !== auth.ownerId) return json({ error: "Vault access could not be verified." }, 502);
    return json({ id: data.id }, 201);
  };
}
