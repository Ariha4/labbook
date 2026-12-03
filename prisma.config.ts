import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Read directly rather than with prisma's env() helper, which throws when the
    // variable is unset: `prisma generate` doesn't need a database and must work
    // in CI jobs (and fresh clones) that have none.
    url: process.env.DATABASE_URL ?? "",
  },
});
