import { describe, expect, it } from "vitest";
import { atOffset, nextMondayUtc } from "./week";

describe("nextMondayUtc", () => {
  it("returns the coming Monday at midnight UTC", () => {
    // Wednesday 2026-03-04
    expect(nextMondayUtc(new Date("2026-03-04T15:30:00Z")).toISOString()).toBe(
      "2026-03-09T00:00:00.000Z",
    );
  });

  it("on a Monday, skips to the following Monday", () => {
    expect(nextMondayUtc(new Date("2026-03-09T00:00:00Z")).toISOString()).toBe(
      "2026-03-16T00:00:00.000Z",
    );
  });

  it("on a Sunday, returns the next day", () => {
    expect(nextMondayUtc(new Date("2026-03-08T23:59:59Z")).toISOString()).toBe(
      "2026-03-09T00:00:00.000Z",
    );
  });

  it("uses the UTC date, not the local one", () => {
    // Monday 01:00 in UTC+05:30 is still Sunday in UTC.
    expect(nextMondayUtc(new Date("2026-03-09T01:00:00+05:30")).toISOString()).toBe(
      "2026-03-09T00:00:00.000Z",
    );
  });

  it("crosses month and year boundaries", () => {
    // Thursday 2026-12-31
    expect(nextMondayUtc(new Date("2026-12-31T12:00:00Z")).toISOString()).toBe(
      "2027-01-04T00:00:00.000Z",
    );
  });
});

describe("atOffset", () => {
  it("adds days and hours", () => {
    const monday = new Date("2026-03-09T00:00:00Z");
    expect(atOffset(monday, 2, 9.5).toISOString()).toBe("2026-03-11T09:30:00.000Z");
  });
});
