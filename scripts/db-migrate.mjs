import { spawnSync } from "node:child_process";

function fail(message) {
  console.error(message);
  process.exit(1);
}

const operation = process.argv[2];
if (operation !== "deploy" && operation !== "status") {
  fail("Expected migrate deploy or status.");
}

const directUrl = process.env.DIRECT_DATABASE_URL;
if (!directUrl) {
  fail("Export DIRECT_DATABASE_URL with the direct PostgreSQL endpoint.");
}

let url;
try {
  url = new URL(directUrl);
} catch {
  fail("DIRECT_DATABASE_URL must be a PostgreSQL URL.");
}

const schemas = url.searchParams.getAll("schema");
const schema = schemas[0] ?? "public";
if (
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  !url.hostname ||
  !/^\/[\w.-]+$/.test(url.pathname) ||
  !/^[\w.-]+$/.test(schema) ||
  schemas.length > 1 ||
  url.searchParams.has("host") ||
  url.searchParams.has("pgbouncer") ||
  url.hash
) {
  fail("Use a direct TCP PostgreSQL URL with an explicit database and a single schema.");
}

const target = `${url.hostname}:${url.port || "5432"}${url.pathname}?schema=${schema}`;
if (process.env.MIGRATION_TARGET !== target) {
  fail(`Migration target mismatch. DIRECT_DATABASE_URL selects ${target}. Check the endpoint and export the intended MIGRATION_TARGET.`);
}

console.log(`Prisma migrate ${operation} on ${target}`);
const result = spawnSync("prisma", ["migrate", operation], { stdio: "inherit" });
if (result.error) {
  fail(`Could not start Prisma: ${result.error.message}`);
}
process.exit(result.status ?? 1);
