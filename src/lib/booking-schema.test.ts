import { describe, expect, it } from "vitest";
import { createBookingSchema, listBookingsQuerySchema } from "./booking-schema";

const valid = {
  startsAt: "2026-03-02T09:00:00Z",
  endsAt: "2026-03-02T10:00:00Z",
};

function issuePaths(input: unknown) {
  const result = createBookingSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.path.join("."));
}

describe("createBookingSchema", () => {
  it("parses times into instants and normalises purpose", () => {
    const parsed = createBookingSchema.parse({
      ...valid,
      endsAt: "2026-03-02T05:30:00-05:00",
      purpose: "  ",
    });
    expect(parsed.startsAt.toISOString()).toBe("2026-03-02T09:00:00.000Z");
    expect(parsed.endsAt.toISOString()).toBe("2026-03-02T10:30:00.000Z");
    expect(parsed.purpose).toBeNull();
  });

  it("rejects times without an offset, on the field that is wrong", () => {
    expect(issuePaths({ ...valid, startsAt: "2026-03-02T09:00:00" })).toEqual([
      "startsAt",
    ]);
  });

  it("rejects impossible calendar dates", () => {
    expect(issuePaths({ ...valid, endsAt: "2026-02-30T10:00:00Z" })).toEqual(["endsAt"]);
  });

  it("rejects an end at or before the start, including across offsets", () => {
    expect(issuePaths({ ...valid, endsAt: valid.startsAt })).toEqual(["endsAt"]);
    // 09:30+01:00 is 08:30Z: earlier than the 09:00Z start despite the bigger number.
    expect(issuePaths({ ...valid, endsAt: "2026-03-02T09:30:00+01:00" })).toEqual([
      "endsAt",
    ]);
  });

  it("allows exactly the maximum length and rejects one minute more", () => {
    expect(issuePaths({ ...valid, endsAt: "2026-03-09T09:00:00Z" })).toEqual([]);
    expect(issuePaths({ ...valid, endsAt: "2026-03-09T09:01:00Z" })).toEqual(["endsAt"]);
  });

  it("rejects unknown keys, including a userId to book on someone else's behalf", () => {
    expect(issuePaths({ ...valid, equipmentId: "x" })).toEqual([""]);
    // The booker is the signed-in user; a body that names one is refused, not ignored.
    expect(issuePaths({ ...valid, userId: "user_2" })).toEqual([""]);
  });
});

describe("listBookingsQuerySchema", () => {
  it("requires both ends of the window, in order and not too wide", () => {
    const ok = listBookingsQuerySchema.safeParse({
      from: "2026-03-02T00:00:00Z",
      to: "2026-03-09T00:00:00Z",
    });
    expect(ok.success).toBe(true);
    expect(
      listBookingsQuerySchema.safeParse({ from: "2026-03-02T00:00:00Z" }).success,
    ).toBe(false);
    expect(
      listBookingsQuerySchema.safeParse({
        from: "2026-03-09T00:00:00Z",
        to: "2026-03-02T00:00:00Z",
      }).success,
    ).toBe(false);
    expect(
      listBookingsQuerySchema.safeParse({
        from: "2026-01-01T00:00:00Z",
        to: "2026-06-01T00:00:00Z",
      }).success,
    ).toBe(false);
  });
});
