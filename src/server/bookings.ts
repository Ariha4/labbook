/**
 * Booking data access, including the rule the whole app exists for: two
 * bookings of the same equipment must never overlap.
 *
 * "Check for a clash, then insert" is only safe if no other request can insert
 * in between. Each booking therefore runs in a transaction that first locks the
 * equipment's row (`SELECT ... FOR UPDATE`). A second request for the same
 * equipment blocks on that lock until the first commits, and its overlap check
 * then sees the first booking. Requests for different equipment lock different
 * rows and don't wait for each other.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { CreateBookingInput, ListBookingsQuery } from "@/lib/booking-schema";
import { canCancelBooking } from "@/lib/permissions";
import type { LabAccess } from "./authz";
import { findScopedEquipmentId } from "./equipment";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "./http";

/** Fields returned to API clients. */
const bookingFields = {
  id: true,
  equipmentId: true,
  userId: true,
  startsAt: true,
  endsAt: true,
  purpose: true,
  createdAt: true,
} as const;

/** How far in the past a booking may start, to absorb clock skew and someone
 * booking the instrument they've just sat down at. */
export const START_GRACE_MS = 5 * 60 * 1000;

/**
 * Book equipment for the signed-in user. `access` comes from requireMembership,
 * so the booking is always made in the caller's own name: there is no way to
 * book on someone else's behalf by sending their id.
 */
export async function createBooking(
  db: PrismaClient,
  { labId, userId }: LabAccess,
  equipmentId: string,
  input: CreateBookingInput,
  now: Date = new Date(),
) {
  const { startsAt, endsAt, purpose } = input;
  if (startsAt.getTime() < now.getTime() - START_GRACE_MS) {
    throw new BadRequestError("bookings can't start in the past");
  }

  return db.$transaction(async (tx) => {
    // Lab-scoped, like every equipment lookup, and held until commit.
    const [equipment] = await tx.$queryRaw<{ active: boolean }[]>`
      SELECT active FROM "Equipment"
      WHERE id = ${equipmentId} AND "labId" = ${labId}
      FOR UPDATE`;
    if (!equipment) throw new NotFoundError("equipment not found");
    // Checked under the lock, so the equipment can't be retired mid-booking.
    if (!equipment.active) throw new ConflictError("equipment is retired");

    // Half-open ranges overlap when each starts before the other ends (see
    // rangesOverlap in lib/time-range.ts). Back-to-back bookings don't match.
    const clash = await tx.booking.findFirst({
      where: { equipmentId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      orderBy: { startsAt: "asc" },
      select: { id: true, startsAt: true, endsAt: true },
    });
    if (clash) {
      throw new ConflictError("equipment is already booked for part of that time", {
        conflict: clash,
      });
    }

    return tx.booking.create({
      data: { equipmentId, userId, startsAt, endsAt, purpose },
      select: bookingFields,
    });
  });
}

/** Bookings of one piece of equipment that overlap [from, to), earliest first. */
export async function listBookings(
  db: PrismaClient,
  labId: string,
  equipmentId: string,
  { from, to }: ListBookingsQuery,
) {
  const id = await findScopedEquipmentId(db, labId, equipmentId);
  return db.booking.findMany({
    where: { equipmentId: id, startsAt: { lt: to }, endsAt: { gt: from } },
    orderBy: { startsAt: "asc" },
    select: bookingFields,
  });
}

/**
 * Cancel an upcoming or in-progress booking: your own, or anyone's if you're a
 * lab admin. Bookings that have already ended are the lab's record of who used
 * what, so they can't be cancelled.
 */
export async function cancelBooking(
  db: PrismaClient,
  access: LabAccess,
  bookingId: string,
  now: Date = new Date(),
) {
  const booking = await db.booking.findFirst({
    where: { id: bookingId, equipment: { labId: access.labId } },
    select: { id: true, userId: true, endsAt: true },
  });
  if (!booking) throw new NotFoundError("booking not found");
  if (!canCancelBooking(access, booking.userId)) {
    throw new ForbiddenError("only lab admins can cancel other people's bookings");
  }
  if (booking.endsAt.getTime() <= now.getTime()) {
    throw new ConflictError("bookings that have ended can't be cancelled");
  }
  await db.booking.delete({ where: { id: booking.id } });
}
