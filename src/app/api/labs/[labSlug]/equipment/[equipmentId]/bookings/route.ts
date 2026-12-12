import { NextResponse } from "next/server";
import { createBookingSchema, listBookingsQuerySchema } from "@/lib/booking-schema";
import { createBooking, listBookings } from "@/server/bookings";
import { getDb } from "@/server/db";
import { handleRouteError, queryParams, readJson } from "@/server/http";

interface Context {
  params: Promise<{ labSlug: string; equipmentId: string }>;
}

/** GET /api/labs/:labSlug/equipment/:equipmentId/bookings?from=...&to=... */
export async function GET(request: Request, { params }: Context) {
  try {
    const { labSlug, equipmentId } = await params;
    const query = listBookingsQuerySchema.parse(queryParams(request));
    const bookings = await listBookings(getDb(), labSlug, equipmentId, query);
    return NextResponse.json({ bookings });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** POST /api/labs/:labSlug/equipment/:equipmentId/bookings */
export async function POST(request: Request, { params }: Context) {
  try {
    const { labSlug, equipmentId } = await params;
    const input = createBookingSchema.parse(await readJson(request));
    const booking = await createBooking(getDb(), labSlug, equipmentId, input);
    return NextResponse.json(booking, {
      status: 201,
      headers: { Location: `/api/labs/${labSlug}/bookings/${booking.id}` },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
