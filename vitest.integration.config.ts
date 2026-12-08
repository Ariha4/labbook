import { defineConfig } from "vitest/config";
import base from "./vitest.config";

// Integration tests talk to a real Postgres at DATABASE_URL and truncate its
// tables, so never point this at a database you care about.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    // Replaces (not extends) the unit-test glob, so `npm test` stays DB-free.
    include: ["tests/integration/**/*.test.ts"],
    setupFiles: ["dotenv/config"],
    // All files share one database; run them one at a time.
    fileParallelism: false,
  },
});
