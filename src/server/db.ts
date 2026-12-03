import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Create a Prisma client that talks to Postgres through the `pg` driver.
 *
 * Prisma 7 clients no longer ship a query engine binary; queries are compiled
 * in-process and sent through a driver adapter, here node-postgres.
 */
export function createPrismaClient(
  connectionString = process.env.DATABASE_URL,
): PrismaClient {
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env and start Postgres.",
    );
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

// Next.js dev mode re-evaluates modules on every edit. Without caching the client
// on globalThis, each reload would open a fresh connection pool until Postgres
// runs out of connections.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** Shared client for route handlers and server components. Created on first use. */
export function getDb(): PrismaClient {
  globalForPrisma.prisma ??= createPrismaClient();
  return globalForPrisma.prisma;
}
