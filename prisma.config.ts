import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    // Single source of truth for both the Prisma CLI and the app runtime.
    // Migrations cannot run through a transaction pooler, so the CLI prefers
    // DIRECT_DATABASE_URL when it is set (e.g. Vercel + a pooled DATABASE_URL).
    url: process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? "",
  },
});
