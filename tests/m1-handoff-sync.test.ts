import test from "node:test";
import assert from "node:assert/strict";
import { syncOnboardingHandoff } from "../src/lib/m1-handoff-sync.ts";

test("handoff is sent with the session token and kept when saving fails", async () => {
  const store = new Map<string, string>();
  const calls: string[] = [];
  let status = 502;
  const original = globalThis.fetch;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        removeItem: (k: string) => store.delete(k),
      },
    },
  });
  globalThis.fetch = async (_input, init) => {
    calls.push(new Headers(init?.headers).get("authorization") ?? "");
    return new Response("{}", { status });
  };
  try {
    const key = "scamshield.m1.handoff.v1";
    store.set(key, JSON.stringify({ expiresAt: Date.now() + 60000 }));
    await syncOnboardingHandoff("t1");
    assert.ok(store.has(key));
    status = 200;
    await syncOnboardingHandoff("t2");
    assert.ok(!store.has(key));
    store.set(key, JSON.stringify({ expiresAt: Date.now() - 1 }));
    await syncOnboardingHandoff("t3");
    assert.ok(!store.has(key));
    assert.deepEqual(calls, ["Bearer t1", "Bearer t2"]);
  } finally {
    globalThis.fetch = original;
    delete (globalThis as { window?: unknown }).window;
  }
});
