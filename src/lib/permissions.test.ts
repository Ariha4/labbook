import { describe, expect, it } from "vitest";
import { can, canCancelBooking, type LabAction, type LabRole } from "./permissions";

describe("can", () => {
  // The full matrix, so adding an action forces a decision for every role.
  const matrix: [LabAction, { MEMBER: boolean; ADMIN: boolean }][] = [
    ["lab:read", { MEMBER: true, ADMIN: true }],
    ["booking:create", { MEMBER: true, ADMIN: true }],
    ["equipment:manage", { MEMBER: false, ADMIN: true }],
    ["booking:cancel-others", { MEMBER: false, ADMIN: true }],
  ];

  it.each(matrix)("%s", (action, expected) => {
    for (const role of ["MEMBER", "ADMIN"] as LabRole[]) {
      expect(can(role, action), role).toBe(expected[role]);
    }
  });
});

describe("canCancelBooking", () => {
  it("lets anyone cancel their own booking", () => {
    expect(canCancelBooking({ userId: "u1", role: "MEMBER" }, "u1")).toBe(true);
    expect(canCancelBooking({ userId: "u1", role: "ADMIN" }, "u1")).toBe(true);
  });

  it("lets only admins cancel someone else's", () => {
    expect(canCancelBooking({ userId: "u1", role: "MEMBER" }, "u2")).toBe(false);
    expect(canCancelBooking({ userId: "u1", role: "ADMIN" }, "u2")).toBe(true);
  });
});
