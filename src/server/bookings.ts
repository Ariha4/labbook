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
import { findLabId, findScopedEquipmentId } from "./equipment";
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

export async function createBooking(
  db: PrismaClient,
  labSlug: string,
  equipmentId: string,
  input: CreateBookingInput,
  now: Date = new Date(),
) {
  const { userId, startsAt, endsAt, purpose } = input;
  if (startsAt.getTime() < now.getTime() - START_GRACE_MS) {
    throw new BadRequestError("bookings can't start in the past");
  }
  const labId = await findLabId(db, labSlug);

  return db.$transaction(async (tx) => {
    // Lab-scoped, like every equipment lookup, and held until commit.
    const [equipment] = await tx.$queryRaw<{ active: boolean }[]>`
      SELECT active FROM "Equipment"
      WHERE id = ${equipmentId} AND "labId" = ${labId}
      FOR UPDATE`;
    if (!equipment) throw new NotFoundError("equipment not found");
    // Checked under the lock, so the equipment can't be retired mid-booking.
    if (!equipment.active) throw new ConflictError("equipment is retired");

    const member = await tx.membership.findUnique({
      where: { userId_labId: { userId, labId } },
      select: { userId: true },
    });
    if (!member) throw new ForbiddenError("user is not a member of this lab");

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
  labSlug: string,
  equipmentId: string,
  { from, to }: ListBookingsQuery,
) {
  const id = await findScopedEquipmentId(db, labSlug, equipmentId);
  return db.booking.findMany({
    where: { equipmentId: id, startsAt: { lt: to }, endsAt: { gt: from } },
    orderBy: { startsAt: "asc" },
    select: bookingFields,
  });
}

/**
 * Cancel an upcoming or in-progress booking. Bookings that have already ended
 * are the lab's record of who used what, so they can't be cancelled.
 */
export async function cancelBooking(
  db: PrismaClient,
  labSlug: string,
  bookingId: string,
  now: Date = new Date(),
) {
  const booking = await db.booking.findFirst({
    where: { id: bookingId, equipment: { lab: { slug: labSlug } } },
    select: { id: true, endsAt: true },
  });
  if (!booking) throw new NotFoundError("booking not found");
  if (booking.endsAt.getTime() <= now.getTime()) {
    throw new ConflictError("bookings that have ended can't be cancelled");
  }
  await db.booking.delete({ where: { id: booking.id } });
}
