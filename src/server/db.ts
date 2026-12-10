import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Run every database session in UTC.
 *
 * The driver adapter sends DateTime parameters as timestamps *without* an
 * offset, and Postgres reads those in the session's timezone. On a server whose
 * default timezone isn't UTC (initdb copies the host's, and some managed
 * databases are configured with a local zone), 14:00Z would be stored as 14:00
 * local: a different instant. Prisma reads it back with the same mistake, so
 * the app looks fine while raw SQL, `now()` and every other client see shifted
 * bookings. Pinning the session timezone keeps the stored instant correct
 * whatever the server default is.
 */
const UTC_SESSION = "-c TimeZone=UTC";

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
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, options: UTC_SESSION }),
  });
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
