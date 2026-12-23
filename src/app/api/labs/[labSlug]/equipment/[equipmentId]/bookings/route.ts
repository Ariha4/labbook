import { NextResponse } from "next/server";
import { createBookingSchema, listBookingsQuerySchema } from "@/lib/booking-schema";
import { requireLabPermission } from "@/server/authz";
import { createBooking, listBookings } from "@/server/bookings";
import { getDb } from "@/server/db";
import { queryParams, readJson } from "@/server/http";
import { withUser } from "@/server/session";

type Params = { labSlug: string; equipmentId: string };

/** GET /api/labs/:labSlug/equipment/:equipmentId/bookings?from=...&to=... (any lab member) */
export const GET = withUser<Params>(async (request, { labSlug, equipmentId }, userId) => {
  const db = getDb();
  const { labId } = await requireLabPermission(db, labSlug, userId, "lab:read");
  const query = listBookingsQuerySchema.parse(queryParams(request));
  return NextResponse.json({
    bookings: await listBookings(db, labId, equipmentId, query),
  });
});

/** POST /api/labs/:labSlug/equipment/:equipmentId/bookings (any lab member, for themselves) */
export const POST = withUser<Params>(
  async (request, { labSlug, equipmentId }, userId) => {
    const db = getDb();
    const access = await requireLabPermission(db, labSlug, userId, "booking:create");
    const input = createBookingSchema.parse(await readJson(request));
    const booking = await createBooking(db, access, equipmentId, input);
    return NextResponse.json(booking, {
      status: 201,
      headers: { Location: `/api/labs/${labSlug}/bookings/${booking.id}` },
    });
  },
);
