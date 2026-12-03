/**
 * Checks the guarantees the database itself enforces: constraints, cascades and
 * timestamp handling. These run against a real, migrated Postgres
 * (`npm run test:integration`), because a mock can't tell us what Postgres does.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPrismaClient } from "@/server/db";

const db = createPrismaClient();

beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "Booking", "Equipment", "Membership", "Lab", "User" RESTART IDENTITY CASCADE',
  );
});

afterAll(async () => {
  await db.$disconnect();
});

async function labWithInstrument() {
  const lab = await db.lab.create({ data: { name: "Test Lab", slug: "test-lab" } });
  const user = await db.user.create({ data: { email: "ada@example.com" } });
  const equipment = await db.equipment.create({
    data: { labId: lab.id, name: "Microscope" },
  });
  return { lab, user, equipment };
}

describe("Booking", () => {
  it("rejects a booking that ends before it starts", async () => {
    const { user, equipment } = await labWithInstrument();
    await expect(
      db.booking.create({
        data: {
          equipmentId: equipment.id,
          userId: user.id,
          startsAt: new Date("2026-03-09T10:00:00Z"),
          endsAt: new Date("2026-03-09T09:00:00Z"),
        },
      }),
    ).rejects.toThrow(/Booking_endsAt_after_startsAt/);
  });

  it("rejects a zero-length booking", async () => {
    const { user, equipment } = await labWithInstrument();
    const at = new Date("2026-03-09T10:00:00Z");
    await expect(
      db.booking.create({
        data: { equipmentId: equipment.id, userId: user.id, startsAt: at, endsAt: at },
      }),
    ).rejects.toThrow(/Booking_endsAt_after_startsAt/);
  });

  it("stores instants, not wall-clock times", async () => {
    const { user, equipment } = await labWithInstrument();
    // 09:00 in New York (UTC-5 in winter) is 14:00 UTC.
    const booking = await db.booking.create({
      data: {
        equipmentId: equipment.id,
        userId: user.id,
        startsAt: new Date("2026-03-02T09:00:00-05:00"),
        endsAt: new Date("2026-03-02T10:00:00-05:00"),
      },
    });
    const stored = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(stored.startsAt.toISOString()).toBe("2026-03-02T14:00:00.000Z");

    // A timestamptz column stores the instant, so a session in another timezone
    // sees the same moment rendered in its own offset, not a shifted wall clock.
    const [, rows] = await db.$transaction([
      db.$executeRawUnsafe("SET LOCAL TIME ZONE 'Asia/Kolkata'"),
      db.$queryRaw<{ text: string }[]>`
        SELECT "startsAt"::text AS text FROM "Booking" WHERE id = ${booking.id}`,
    ]);
    expect(rows[0]?.text).toBe("2026-03-02 19:30:00+05:30");
  });

  it("can't orphan history by deleting a user who has bookings", async () => {
    const { user, equipment } = await labWithInstrument();
    await db.booking.create({
      data: {
        equipmentId: equipment.id,
        userId: user.id,
        startsAt: new Date("2026-03-09T09:00:00Z"),
        endsAt: new Date("2026-03-09T10:00:00Z"),
      },
    });
    await expect(db.user.delete({ where: { id: user.id } })).rejects.toThrow();
    expect(await db.booking.count()).toBe(1);
  });
});

describe("Equipment", () => {
  it("requires names to be unique within a lab", async () => {
    const { lab } = await labWithInstrument();
    await expect(
      db.equipment.create({ data: { labId: lab.id, name: "Microscope" } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("allows the same name in different labs", async () => {
    await labWithInstrument();
    const other = await db.lab.create({ data: { name: "Other Lab", slug: "other-lab" } });
    await expect(
      db.equipment.create({ data: { labId: other.id, name: "Microscope" } }),
    ).resolves.toMatchObject({ name: "Microscope" });
  });
});

describe("Membership", () => {
  it("defaults to MEMBER and allows one membership per user per lab", async () => {
    const { lab, user } = await labWithInstrument();
    const membership = await db.membership.create({
      data: { userId: user.id, labId: lab.id },
    });
    expect(membership.role).toBe("MEMBER");
    await expect(
      db.membership.create({ data: { userId: user.id, labId: lab.id, role: "ADMIN" } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });
});

describe("deleting a lab", () => {
  it("removes its equipment, memberships and bookings but keeps the users", async () => {
    const { lab, user, equipment } = await labWithInstrument();
    await db.membership.create({
      data: { userId: user.id, labId: lab.id, role: "ADMIN" },
    });
    await db.booking.create({
      data: {
        equipmentId: equipment.id,
        userId: user.id,
        startsAt: new Date("2026-03-09T09:00:00Z"),
        endsAt: new Date("2026-03-09T10:00:00Z"),
      },
    });

    await db.lab.delete({ where: { id: lab.id } });

    expect(await db.equipment.count()).toBe(0);
    expect(await db.membership.count()).toBe(0);
    expect(await db.booking.count()).toBe(0);
    expect(await db.user.count()).toBe(1);
  });
});
