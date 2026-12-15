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
    env: {
      ...base.test?.env,
      AUTH_URL: "http://localhost:3000",
      AUTH_SECRET: "test-only-secret",
      AUTH_GITHUB_ID: "test-client-id",
      AUTH_GITHUB_SECRET: "test-client-secret",
    },
    // next-auth imports "next/server" without a file extension, which Next's
    // bundler and Vite resolve but plain Node doesn't. Let Vite process it.
    server: { deps: { inline: ["next-auth"] } },
    // All files share one database; run them one at a time.
    fileParallelism: false,
  },
});
