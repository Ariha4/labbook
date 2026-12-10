/**
 * Regression test: bookings must be stored as the right instant even when the
 * Postgres server's default timezone isn't UTC.
 *
 * CI's Postgres defaults to UTC, which hides the bug, so this test switches the
 * database default to New York for its own connections and checks what lands
 * on disk with raw SQL (Prisma alone would read its own mistake back as correct).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createPrismaClient } from "@/server/db";

const admin = createPrismaClient();
let db: PrismaClient;

async function setDatabaseTimezone(zone: string | null) {
  const value = zone === null ? "RESET TimeZone" : `SET TimeZone = '${zone}'`;
  // Applies to sessions opened afterwards, so `db` must be created after this.
  await admin.$executeRawUnsafe(
    `DO $$ BEGIN EXECUTE format('ALTER DATABASE %I ${value.replace(/'/g, "''")}', current_database()); END $$`,
  );
}

beforeAll(async () => {
  await setDatabaseTimezone("America/New_York");
  db = createPrismaClient();
  await db.$executeRawUnsafe(
    'TRUNCATE "Booking", "Equipment", "Membership", "Lab", "User" RESTART IDENTITY CASCADE',
  );
});

afterAll(async () => {
  await db.$disconnect();
  await setDatabaseTimezone(null);
  await admin.$disconnect();
});

it("stores 14:00Z as 14:00Z on a server whose default timezone is not UTC", async () => {
  const lab = await db.lab.create({ data: { name: "Lab", slug: "lab" } });
  const user = await db.user.create({ data: { email: "ada@example.com" } });
  const equipment = await db.equipment.create({ data: { labId: lab.id, name: "PCR" } });
  const booking = await db.booking.create({
    data: {
      equipmentId: equipment.id,
      userId: user.id,
      startsAt: new Date("2026-03-02T14:00:00Z"),
      endsAt: new Date("2026-03-02T15:00:00Z"),
    },
  });

  const rows = await admin.$queryRaw<{ utc: string }[]>`
    SELECT ("startsAt" AT TIME ZONE 'UTC')::text AS utc FROM "Booking"
    WHERE id = ${booking.id}`;
  expect(rows[0]?.utc).toBe("2026-03-02 14:00:00");
});
