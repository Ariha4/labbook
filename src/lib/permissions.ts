/**
 * Who may do what inside a lab. This is the whole policy in one place, free of
 * HTTP and database code, so it can be read (and unit tested) on its own.
 *
 * Roles are per lab (see the Membership model): an admin of one lab is just a
 * member, or a stranger, in another. Someone with no membership in a lab gets no
 * role at all, and the server treats that lab as if it didn't exist.
 */

/** Mirrors the LabRole enum in prisma/schema.prisma. */
export type LabRole = "ADMIN" | "MEMBER";

export type LabAction =
  /** See the lab's equipment and bookings. */
  | "lab:read"
  /** Add, edit, retire or restore equipment. */
  | "equipment:manage"
  /** Book equipment for yourself. */
  | "booking:create"
  /** Cancel a booking someone else made. Cancelling your own needs only membership. */
  | "booking:cancel-others";

const ALLOWED: Record<LabRole, ReadonlySet<LabAction>> = {
  MEMBER: new Set(["lab:read", "booking:create"]),
  ADMIN: new Set([
    "lab:read",
    "booking:create",
    "equipment:manage",
    "booking:cancel-others",
  ]),
};

export function can(role: LabRole, action: LabAction): boolean {
  return ALLOWED[role].has(action);
}

/**
 * Anyone in the lab may cancel their own booking; only an admin may cancel
 * someone else's (say, to free an instrument that needs urgent maintenance).
 */
export function canCancelBooking(
  actor: { userId: string; role: LabRole },
  bookingOwnerId: string,
): boolean {
  return actor.userId === bookingOwnerId || can(actor.role, "booking:cancel-others");
}
