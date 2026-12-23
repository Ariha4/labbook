import { requireMembership } from "@/server/authz";
import { cancelBooking } from "@/server/bookings";
import { getDb } from "@/server/db";
import { withUser } from "@/server/session";

type Params = { labSlug: string; bookingId: string };

/**
 * DELETE /api/labs/:labSlug/bookings/:bookingId (cancels an upcoming booking).
 * Members may cancel their own bookings, admins anyone's; cancelBooking checks
 * which, since that depends on who made the booking.
 */
export const DELETE = withUser<Params>(
  async (_request, { labSlug, bookingId }, userId) => {
    const db = getDb();
    await cancelBooking(db, await requireMembership(db, labSlug, userId), bookingId);
    return new Response(null, { status: 204 });
  },
);
