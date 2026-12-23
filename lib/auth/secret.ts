import { randomBytes } from "node:crypto";

const DEVELOPMENT_SECRET = "luckywiki-dev-secret-change-me-please-update";

/** Values published in this repository. They sign nothing safely. */
const PUBLIC_SECRETS = new Set([
  DEVELOPMENT_SECRET,
  "change-me",
  "replace-with-a-random-secret-of-at-least-32-characters",
]);

type SecretEnvironment = {
  BETTER_AUTH_SECRET?: string;
  NODE_ENV?: string;
  NEXT_PHASE?: string;
};

/**
 * Resolves the key that signs sessions. Anyone who knows it can sign in as any
 * user, so in production a missing or published value is an error instead of a
 * silent fallback. Public pages do not load the auth module and keep working.
 */
export function resolveAuthSecret(env: SecretEnvironment = process.env): string {
  const secret = env.BETTER_AUTH_SECRET?.trim();

  if (env.NODE_ENV !== "production") {
    return secret || DEVELOPMENT_SECRET;
  }

  if (secret && !PUBLIC_SECRETS.has(secret)) {
    return secret;
  }

  // `next build` evaluates this module without serving any request, and CI
  // builds do not have the secret. A throwaway value cannot outlive the build.
  if (env.NEXT_PHASE === "phase-production-build") {
    return randomBytes(32).toString("hex");
  }

  throw new Error(
    secret
      ? "BETTER_AUTH_SECRET is still set to a public example value. Generate one with `openssl rand -base64 32`."
      : "BETTER_AUTH_SECRET is required in production. Generate one with `openssl rand -base64 32`.",
  );
}
