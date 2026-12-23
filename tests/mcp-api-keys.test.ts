import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_RATE_LIMIT, parseApiKeyInput } from "@/lib/mcp/api-keys";
import { getIdentityRateLimit } from "@/lib/mcp/auth";

test("a key can never be created with a limit that disables limiting", () => {
  for (const rateLimit of [0, -1, 1.5, Number.NaN, "5", 100_001]) {
    const result = parseApiKeyInput({ name: "k", rateLimit }, { allowUnlimited: true });
    assert.equal(result.ok, false, String(rateLimit));
  }
});

test("only root admins can create unlimited keys", () => {
  const body = { name: " k ", rateLimit: null };

  assert.deepEqual(parseApiKeyInput(body, { allowUnlimited: true }), {
    ok: true,
    name: "k",
    rateLimit: null,
  });
  const rejected = parseApiKeyInput(body, { allowUnlimited: false });
  assert.equal(!rejected.ok && rejected.status, 403);
});

test("an omitted limit uses the default and malformed bodies are rejected", () => {
  const result = parseApiKeyInput({ name: "k" }, { allowUnlimited: false });
  assert.equal(result.ok && result.rateLimit, DEFAULT_RATE_LIMIT);
  assert.equal(parseApiKeyInput(null, { allowUnlimited: true }).ok, false);
});

test("keys already stored with a zero limit fall back to the default", () => {
  assert.equal(getIdentityRateLimit({ type: "global-key", rateLimit: 0 }), DEFAULT_RATE_LIMIT);
  assert.equal(getIdentityRateLimit({ type: "global-key", rateLimit: 5 }), 5);
  assert.equal(getIdentityRateLimit({ type: "global-key", rateLimit: null }), null);
});
