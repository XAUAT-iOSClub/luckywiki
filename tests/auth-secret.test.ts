import test from "node:test";
import assert from "node:assert/strict";
import { resolveAuthSecret } from "@/lib/auth/secret";

const strong = "k3y-".repeat(12);

test("production requires a private auth secret", () => {
  assert.equal(
    resolveAuthSecret({ NODE_ENV: "production", BETTER_AUTH_SECRET: strong }),
    strong,
  );
  assert.throws(() => resolveAuthSecret({ NODE_ENV: "production" }), /required/);
  assert.throws(
    () => resolveAuthSecret({ NODE_ENV: "production", BETTER_AUTH_SECRET: "  " }),
    /required/,
  );

  for (const value of ["luckywiki-dev-secret-change-me-please-update", "change-me"]) {
    assert.throws(
      () => resolveAuthSecret({ NODE_ENV: "production", BETTER_AUTH_SECRET: value }),
      /public example value/,
    );
  }
});

test("a build without the secret uses a random throwaway value", () => {
  const env = { NODE_ENV: "production", NEXT_PHASE: "phase-production-build" };

  assert.notEqual(resolveAuthSecret(env), resolveAuthSecret(env));
});

test("development works without configuration", () => {
  assert.ok(resolveAuthSecret({ NODE_ENV: "development" }).length >= 32);
});
