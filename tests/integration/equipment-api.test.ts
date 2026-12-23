/**
 * Exercises the equipment route handlers end to end: a real Request goes in,
 * the handler validates it and talks to a real Postgres, and we assert on the
 * HTTP response. No server process is needed; Next.js route handlers are plain
 * async functions.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as collection from "@/app/api/labs/[labSlug]/equipment/route";
import * as item from "@/app/api/labs/[labSlug]/equipment/[equipmentId]/route";
import { getDb } from "@/server/db";
import { apiRequest, sessionCookieFor } from "./session-helpers";

const db = getDb();
/** Session of an admin of both labs. Who may do what is tested in authorization.test.ts. */
let adminCookie: string;

beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "Booking", "Equipment", "Membership", "Lab", "User" RESTART IDENTITY CASCADE',
  );
  const admin = await db.user.create({ data: { email: "admin@example.com" } });
  for (const slug of ["test-lab", "other-lab"]) {
    await db.lab.create({
      data: {
        name: slug,
        slug,
        memberships: { create: { userId: admin.id, role: "ADMIN" } },
      },
    });
  }
  adminCookie = await sessionCookieFor(db, admin.id);
});

afterAll(async () => {
  await db.$disconnect();
});

const BASE = "http://localhost/api/labs";

function request(method: string, path: string, body?: unknown) {
  return apiRequest(method, `${BASE}${path}`, { body, cookie: adminCookie });
}

function labCtx(labSlug: string) {
  return { params: Promise.resolve({ labSlug }) };
}

function itemCtx(labSlug: string, equipmentId: string) {
  return { params: Promise.resolve({ labSlug, equipmentId }) };
}

async function create(labSlug: string, body: unknown) {
  return collection.POST(request("POST", `/${labSlug}/equipment`, body), labCtx(labSlug));
}

async function createOk(labSlug: string, body: Record<string, unknown>) {
  const res = await create(labSlug, body);
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; name: string; active: boolean };
}

async function list(labSlug: string, query = "") {
  const res = await collection.GET(
    request("GET", `/${labSlug}/equipment${query}`),
    labCtx(labSlug),
  );
  return { res, body: (await res.json()) as { equipment: { name: string }[] } };
}

describe("POST /api/labs/:labSlug/equipment", () => {
  it("creates equipment and returns it with a Location header", async () => {
    const res = await create("test-lab", {
      name: "  Confocal microscope ",
      location: "Room B12",
      description: "",
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({
      name: "Confocal microscope",
      location: "Room B12",
      description: null,
      active: true,
    });
    expect(res.headers.get("location")).toBe(`/api/labs/test-lab/equipment/${body.id}`);
    expect(body).not.toHaveProperty("labId");
  });

  it("returns 400 with per-field issues for invalid input", async () => {
    const res = await create("test-lab", { name: "", colour: "red" });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("validation failed");
    expect(body.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "name" })]),
    );
    expect(await db.equipment.count()).toBe(0);
  });

  it("returns 400 for malformed or missing JSON", async () => {
    expect((await create("test-lab", "{not json")).status).toBe(400);
    const empty = await collection.POST(
      request("POST", "/test-lab/equipment"),
      labCtx("test-lab"),
    );
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: "request body must be JSON" });
  });

  it("returns 409 for a duplicate name in the same lab, but allows it in another", async () => {
    await createOk("test-lab", { name: "qPCR machine" });
    const dup = await create("test-lab", { name: "qPCR machine" });
    expect(dup.status).toBe(409);
    await createOk("other-lab", { name: "qPCR machine" });
  });

  it("returns 404 for an unknown lab", async () => {
    const res = await create("no-such-lab", { name: "Centrifuge" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "lab not found" });
  });
});

describe("GET /api/labs/:labSlug/equipment", () => {
  it("lists only this lab's active equipment, sorted by name", async () => {
    await createOk("test-lab", { name: "Ultracentrifuge" });
    await createOk("test-lab", { name: "Confocal microscope" });
    await createOk("other-lab", { name: "Mass spectrometer" });
    const retired = await createOk("test-lab", { name: "Old PCR" });
    await item.DELETE(request("DELETE", ""), itemCtx("test-lab", retired.id));

    const { res, body } = await list("test-lab");
    expect(res.status).toBe(200);
    expect(body.equipment.map((e) => e.name)).toEqual([
      "Confocal microscope",
      "Ultracentrifuge",
    ]);
  });

  it("includes retired equipment when asked", async () => {
    const retired = await createOk("test-lab", { name: "Old PCR" });
    await item.DELETE(request("DELETE", ""), itemCtx("test-lab", retired.id));
    const { body } = await list("test-lab", "?includeRetired=true");
    expect(body.equipment.map((e) => e.name)).toEqual(["Old PCR"]);
  });

  it("rejects an invalid query parameter", async () => {
    const { res } = await list("test-lab", "?includeRetired=yes");
    expect(res.status).toBe(400);
  });

  it("returns 404 for an unknown lab rather than an empty list", async () => {
    const { res } = await list("no-such-lab");
    expect(res.status).toBe(404);
  });
});

describe("/api/labs/:labSlug/equipment/:equipmentId", () => {
  it("gets, updates and clears fields", async () => {
    const created = await createOk("test-lab", { name: "qPCR", location: "Bench 4" });

    const got = await item.GET(request("GET", ""), itemCtx("test-lab", created.id));
    expect(got.status).toBe(200);
    expect(await got.json()).toMatchObject({ name: "qPCR", location: "Bench 4" });

    const patched = await item.PATCH(
      request("PATCH", "", { name: "qPCR machine", location: null }),
      itemCtx("test-lab", created.id),
    );
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ name: "qPCR machine", location: null });
  });

  it("leaves fields that a PATCH omits unchanged", async () => {
    const created = await createOk("test-lab", {
      name: "qPCR",
      location: "Bench 4",
      description: "96-well",
    });
    await item.PATCH(
      request("PATCH", "", { location: "Bench 5" }),
      itemCtx("test-lab", created.id),
    );
    const stored = await db.equipment.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored).toMatchObject({
      name: "qPCR",
      location: "Bench 5",
      description: "96-well",
    });
  });

  it("returns 409 when renaming onto an existing name", async () => {
    await createOk("test-lab", { name: "Microscope A" });
    const b = await createOk("test-lab", { name: "Microscope B" });
    const res = await item.PATCH(
      request("PATCH", "", { name: "Microscope A" }),
      itemCtx("test-lab", b.id),
    );
    expect(res.status).toBe(409);
  });

  it("returns 400 for an empty PATCH", async () => {
    const created = await createOk("test-lab", { name: "qPCR" });
    const res = await item.PATCH(
      request("PATCH", "", {}),
      itemCtx("test-lab", created.id),
    );
    expect(res.status).toBe(400);
  });

  it("returns 404 for an unknown id", async () => {
    const res = await item.GET(request("GET", ""), itemCtx("test-lab", "does-not-exist"));
    expect(res.status).toBe(404);
  });

  it("hides another lab's equipment behind a 404 and never modifies it", async () => {
    const theirs = await createOk("other-lab", { name: "Mass spectrometer" });
    const ctx = itemCtx("test-lab", theirs.id);

    expect((await item.GET(request("GET", ""), ctx)).status).toBe(404);
    expect(
      (await item.PATCH(request("PATCH", "", { name: "Mine now" }), ctx)).status,
    ).toBe(404);
    expect((await item.DELETE(request("DELETE", ""), ctx)).status).toBe(404);

    const stored = await db.equipment.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(stored).toMatchObject({ name: "Mass spectrometer", active: true });
  });

  it("DELETE retires instead of deleting, keeping bookings, and can be undone", async () => {
    const created = await createOk("test-lab", { name: "Confocal microscope" });
    const user = await db.user.create({ data: { email: "ada@example.com" } });
    await db.booking.create({
      data: {
        equipmentId: created.id,
        userId: user.id,
        startsAt: new Date("2026-03-09T09:00:00Z"),
        endsAt: new Date("2026-03-09T10:00:00Z"),
      },
    });

    const res = await item.DELETE(request("DELETE", ""), itemCtx("test-lab", created.id));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ active: false });
    // Retiring twice is fine.
    expect(
      (await item.DELETE(request("DELETE", ""), itemCtx("test-lab", created.id))).status,
    ).toBe(200);
    expect(await db.booking.count()).toBe(1);

    const restored = await item.PATCH(
      request("PATCH", "", { active: true }),
      itemCtx("test-lab", created.id),
    );
    expect(await restored.json()).toMatchObject({ active: true });
  });
});
