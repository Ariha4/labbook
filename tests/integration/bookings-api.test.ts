/**
 * Booking route handlers against a real Postgres. The overlap rule is checked
 * case by case, and once under real concurrency, since a race is exactly what a
 * check-then-insert without a lock would lose.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as collection from "@/app/api/labs/[labSlug]/equipment/[equipmentId]/bookings/route";
import * as item from "@/app/api/labs/[labSlug]/bookings/[bookingId]/route";
import { getDb } from "@/server/db";
import { atOffset, nextMondayUtc } from "@/lib/week";

const db = getDb();
// Always in the future, so the "no past bookings" rule never trips by accident.
const monday = nextMondayUtc(new Date());
const at = (hours: number) => atOffset(monday, 0, hours).toISOString();

/** Rewrite a UTC ISO instant with a fixed offset, e.g. 14:00Z at -5 is 09:00-05:00. */
function inOffset(iso: string, hours: number): string {
  const local = new Date(Date.parse(iso) + hours * 3600_000).toISOString().slice(0, 19);
  const sign = hours < 0 ? "-" : "+";
  const abs = Math.abs(hours);
  const hh = String(Math.floor(abs)).padStart(2, "0");
  const mm = String(Math.round((abs % 1) * 60)).padStart(2, "0");
  return `${local}${sign}${hh}:${mm}`;
}

let userId: string;
let microscopeId: string;
let pcrId: string;

beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "Booking", "Equipment", "Membership", "Lab", "User" RESTART IDENTITY CASCADE',
  );
  const lab = await db.lab.create({ data: { name: "Test Lab", slug: "test-lab" } });
  await db.lab.create({ data: { name: "Other Lab", slug: "other-lab" } });
  const user = await db.user.create({ data: { email: "ada@example.com" } });
  await db.membership.create({ data: { userId: user.id, labId: lab.id } });
  const microscope = await db.equipment.create({
    data: { labId: lab.id, name: "Microscope" },
  });
  const pcr = await db.equipment.create({ data: { labId: lab.id, name: "PCR" } });
  userId = user.id;
  microscopeId = microscope.id;
  pcrId = pcr.id;
});

afterAll(async () => {
  await db.$disconnect();
});

function book(
  startsAt: string,
  endsAt: string,
  { equipmentId = microscopeId, labSlug = "test-lab", user = userId } = {},
) {
  const request = new Request(`http://localhost/api/labs/${labSlug}/x/bookings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId: user, startsAt, endsAt }),
  });
  return collection.POST(request, { params: Promise.resolve({ labSlug, equipmentId }) });
}

async function bookOk(startsAt: string, endsAt: string) {
  const res = await book(startsAt, endsAt);
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; startsAt: string };
}

function cancel(bookingId: string, labSlug = "test-lab") {
  return item.DELETE(new Request("http://localhost", { method: "DELETE" }), {
    params: Promise.resolve({ labSlug, bookingId }),
  });
}

describe("POST .../equipment/:equipmentId/bookings", () => {
  it("creates a booking and points Location at it", async () => {
    const res = await book(at(9), at(10));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ equipmentId: microscopeId, userId, startsAt: at(9) });
    expect(res.headers.get("location")).toBe(`/api/labs/test-lab/bookings/${body.id}`);
  });

  // Existing booking is 10:00-12:00. Each case is [start, end) in hours.
  it.each([
    ["identical", 10, 12],
    ["overlaps the start", 9, 11],
    ["overlaps the end", 11, 13],
    ["inside it", 10.5, 11.5],
    ["contains it", 9, 13],
    ["shares only the start instant", 10, 10.25],
  ])("rejects a booking that %s with 409 and the clash", async (_name, start, end) => {
    const existing = await bookOk(at(10), at(12));
    const res = await book(at(start), at(end));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "equipment is already booked for part of that time",
      conflict: { id: existing.id, startsAt: at(10), endsAt: at(12) },
    });
    expect(await db.booking.count()).toBe(1);
  });

  it("allows back-to-back bookings on either side", async () => {
    await bookOk(at(10), at(12));
    await bookOk(at(8), at(10));
    await bookOk(at(12), at(14));
  });

  it("compares instants, not wall-clock times, across offsets", async () => {
    await bookOk(at(14), at(15));
    // The same instants written in New York winter time and in India time.
    expect((await book(inOffset(at(14), -5), inOffset(at(15), -5))).status).toBe(409);
    expect((await book(inOffset(at(14.5), 5.5), inOffset(at(16), 5.5))).status).toBe(409);
    expect((await book(inOffset(at(15), -5), inOffset(at(16), -5))).status).toBe(201);
  });

  it("lets different equipment be booked for the same time", async () => {
    await bookOk(at(10), at(12));
    expect((await book(at(10), at(12), { equipmentId: pcrId })).status).toBe(201);
  });

  it("gives exactly one of many simultaneous overlapping requests the slot", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => book(at(10 + i * 0.1), at(11 + i * 0.1))),
    );
    const statuses = results.map((res) => res.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
    expect(await db.booking.count()).toBe(1);
  });

  it("refuses retired equipment, past start times and non-members", async () => {
    const pastStart = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    expect((await book(pastStart, at(1))).status).toBe(400);

    const outsider = await db.user.create({ data: { email: "eve@example.com" } });
    const res = await book(at(9), at(10), { user: outsider.id });
    expect(res.status).toBe(403);

    await db.equipment.update({ where: { id: microscopeId }, data: { active: false } });
    expect((await book(at(9), at(10))).status).toBe(409);
    expect(await db.booking.count()).toBe(0);
  });

  it("returns 404 for another lab's equipment and 400 for bad input", async () => {
    expect((await book(at(9), at(10), { labSlug: "other-lab" })).status).toBe(404);
    expect((await book("2026-03-02T09:00", at(10))).status).toBe(400);
  });
});

describe("GET .../equipment/:equipmentId/bookings", () => {
  function list(from: string, to: string, equipmentId = microscopeId) {
    const url = `http://localhost/x?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    return collection.GET(new Request(url), {
      params: Promise.resolve({ labSlug: "test-lab", equipmentId }),
    });
  }

  it("returns bookings overlapping the window, earliest first", async () => {
    await bookOk(at(14), at(16));
    await bookOk(at(8), at(10)); // ends exactly at the window start: excluded
    await bookOk(at(11), at(12));
    await bookOk(at(20), at(21)); // starts after the window: excluded
    const res = await list(at(10), at(15));
    expect(res.status).toBe(200);
    const { bookings } = (await res.json()) as { bookings: { startsAt: string }[] };
    expect(bookings.map((b) => b.startsAt)).toEqual([at(11), at(14)]);
  });

  it("requires a valid window", async () => {
    expect((await list(at(15), at(10))).status).toBe(400);
  });
});

describe("DELETE /api/labs/:labSlug/bookings/:bookingId", () => {
  it("cancels a booking and frees the slot", async () => {
    const booking = await bookOk(at(10), at(12));
    expect((await cancel(booking.id)).status).toBe(204);
    await bookOk(at(10), at(12));
  });

  it("hides other labs' bookings and keeps finished ones", async () => {
    const booking = await bookOk(at(10), at(12));
    expect((await cancel(booking.id, "other-lab")).status).toBe(404);
    expect((await cancel("missing")).status).toBe(404);

    const past = await db.booking.create({
      data: {
        equipmentId: pcrId,
        userId,
        startsAt: new Date("2025-01-06T09:00:00Z"),
        endsAt: new Date("2025-01-06T10:00:00Z"),
      },
    });
    expect((await cancel(past.id)).status).toBe(409);
    expect(await db.booking.count()).toBe(2);
  });
});
