/**
 * Who may call which route. Each test signs in as a different kind of user and
 * checks both the status code and that a refused request changed nothing.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as bookingItem from "@/app/api/labs/[labSlug]/bookings/[bookingId]/route";
import * as bookings from "@/app/api/labs/[labSlug]/equipment/[equipmentId]/bookings/route";
import * as equipmentItem from "@/app/api/labs/[labSlug]/equipment/[equipmentId]/route";
import * as equipment from "@/app/api/labs/[labSlug]/equipment/route";
import { atOffset, nextMondayUtc } from "@/lib/week";
import { getDb } from "@/server/db";
import { apiRequest, SESSION_COOKIE, sessionCookieFor } from "./session-helpers";

const db = getDb();
const monday = nextMondayUtc(new Date());
const at = (hours: number) => atOffset(monday, 0, hours).toISOString();
const URL = "http://localhost/api/x";

let labId: string;
let microscopeId: string;
const users: Record<"admin" | "member" | "otherMember" | "outsider", string> = {
  admin: "",
  member: "",
  otherMember: "",
  outsider: "",
};
const cookies = { ...users };

beforeEach(async () => {
  await db.$executeRawUnsafe('TRUNCATE "Lab", "User" RESTART IDENTITY CASCADE');
  const lab = await db.lab.create({ data: { name: "Test Lab", slug: "test-lab" } });
  const otherLab = await db.lab.create({
    data: { name: "Other Lab", slug: "other-lab" },
  });
  labId = lab.id;
  for (const name of Object.keys(users) as (keyof typeof users)[]) {
    const user = await db.user.create({ data: { email: `${name}@example.com` } });
    users[name] = user.id;
    cookies[name] = await sessionCookieFor(db, user.id);
  }
  await db.membership.createMany({
    data: [
      { userId: users.admin, labId, role: "ADMIN" },
      { userId: users.member, labId, role: "MEMBER" },
      { userId: users.otherMember, labId, role: "MEMBER" },
      // Runs the other lab, which gives no extra rights in this one.
      { userId: users.member, labId: otherLab.id, role: "ADMIN" },
      // The outsider runs a lab too, just not this one.
      { userId: users.outsider, labId: otherLab.id, role: "ADMIN" },
    ],
  });
  const microscope = await db.equipment.create({ data: { labId, name: "Microscope" } });
  microscopeId = microscope.id;
});

afterAll(() => db.$disconnect());

/** Every API route, called with the given cookie (or none). */
function everyRoute(cookie: string | undefined, labSlug = "test-lab") {
  const eq = { params: Promise.resolve({ labSlug, equipmentId: microscopeId }) };
  const req = (method: string, body?: unknown) =>
    apiRequest(method, URL, { body, cookie });
  const window = `?from=${encodeURIComponent(at(0))}&to=${encodeURIComponent(at(24))}`;
  return {
    "list equipment": () =>
      equipment.GET(req("GET"), { params: Promise.resolve({ labSlug }) }),
    "create equipment": () =>
      equipment.POST(req("POST", { name: "Centrifuge" }), {
        params: Promise.resolve({ labSlug }),
      }),
    "get equipment": () => equipmentItem.GET(req("GET"), eq),
    "update equipment": () => equipmentItem.PATCH(req("PATCH", { name: "Renamed" }), eq),
    "retire equipment": () => equipmentItem.DELETE(req("DELETE"), eq),
    "list bookings": () => bookings.GET(apiRequest("GET", URL + window, { cookie }), eq),
    "create booking": () =>
      bookings.POST(req("POST", { startsAt: at(9), endsAt: at(10) }), eq),
    "cancel booking": () =>
      bookingItem.DELETE(req("DELETE"), {
        params: Promise.resolve({ labSlug, bookingId: "any" }),
      }),
  };
}

async function expectNothingChanged() {
  expect(
    await db.equipment.findUniqueOrThrow({ where: { id: microscopeId } }),
  ).toMatchObject({ name: "Microscope", active: true });
  expect(await db.equipment.count()).toBe(1);
  expect(await db.booking.count()).toBe(0);
}

describe("signed-out requests", () => {
  it("get 401 on every route", async () => {
    for (const [name, call] of Object.entries(everyRoute(undefined))) {
      const res = await call();
      expect(res.status, name).toBe(401);
      expect(await res.json(), name).toEqual({ error: "sign in required" });
    }
    await expectNothingChanged();
  });

  it("get 401 with a made-up, expired or deleted session", async () => {
    const list = (cookie: string) => everyRoute(cookie)["list equipment"]();
    expect((await list(`${SESSION_COOKIE}=not-a-real-token`)).status).toBe(401);

    await db.session.updateMany({
      where: { userId: users.member },
      data: { expires: new Date(Date.now() - 1000) },
    });
    expect((await list(cookies.member)).status).toBe(401);

    expect((await list(cookies.admin)).status).toBe(200);
    await db.session.deleteMany({ where: { userId: users.admin } }); // sign out
    expect((await list(cookies.admin)).status).toBe(401);
  });
});

describe("signed-in users outside the lab", () => {
  it("get the same 404 as for a lab that doesn't exist, on every route", async () => {
    for (const labSlug of ["test-lab", "no-such-lab"]) {
      for (const [name, call] of Object.entries(everyRoute(cookies.outsider, labSlug))) {
        const res = await call();
        expect(res.status, `${name} in ${labSlug}`).toBe(404);
        expect(await res.json()).toEqual({ error: "lab not found" });
      }
    }
    await expectNothingChanged();
  });

  it("lose access as soon as their membership is removed", async () => {
    const list = () => everyRoute(cookies.otherMember)["list equipment"]();
    expect((await list()).status).toBe(200);
    await db.membership.delete({
      where: { userId_labId: { userId: users.otherMember, labId } },
    });
    expect((await list()).status).toBe(404);
  });
});

describe("members", () => {
  it("can read the lab but not manage equipment, even as admin of another lab", async () => {
    const routes = everyRoute(cookies.member);
    expect((await routes["list equipment"]()).status).toBe(200);
    expect((await routes["get equipment"]()).status).toBe(200);
    expect((await routes["list bookings"]()).status).toBe(200);
    for (const name of [
      "create equipment",
      "update equipment",
      "retire equipment",
    ] as const) {
      const res = await routes[name]();
      expect(res.status, name).toBe(403);
      expect(await res.json()).toEqual({
        error: "your role in this lab doesn't allow this",
      });
    }
    await expectNothingChanged();
  });

  it("book in their own name, and can't name someone else", async () => {
    const res = await everyRoute(cookies.member)["create booking"]();
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ userId: users.member });

    const eq = {
      params: Promise.resolve({ labSlug: "test-lab", equipmentId: microscopeId }),
    };
    const spoofed = await bookings.POST(
      apiRequest("POST", URL, {
        body: { userId: users.admin, startsAt: at(11), endsAt: at(12) },
        cookie: cookies.member,
      }),
      eq,
    );
    expect(spoofed.status).toBe(400);
    expect(await db.booking.count()).toBe(1);
  });
});

describe("cancelling bookings", () => {
  async function bookingBy(userId: string) {
    return db.booking.create({
      data: {
        equipmentId: microscopeId,
        userId,
        startsAt: new Date(at(9)),
        endsAt: new Date(at(10)),
      },
    });
  }
  function cancel(bookingId: string, cookie: string) {
    return bookingItem.DELETE(apiRequest("DELETE", URL, { cookie }), {
      params: Promise.resolve({ labSlug: "test-lab", bookingId }),
    });
  }

  it("members can cancel their own booking", async () => {
    const booking = await bookingBy(users.member);
    expect((await cancel(booking.id, cookies.member)).status).toBe(204);
  });

  it("members can't cancel someone else's booking", async () => {
    const booking = await bookingBy(users.otherMember);
    const res = await cancel(booking.id, cookies.member);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "only lab admins can cancel other people's bookings",
    });
    expect(await db.booking.count()).toBe(1);
  });

  it("admins can cancel anyone's booking", async () => {
    const booking = await bookingBy(users.member);
    expect((await cancel(booking.id, cookies.admin)).status).toBe(204);
    expect(await db.booking.count()).toBe(0);
  });
});
