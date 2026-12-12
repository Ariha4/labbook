import { cancelBooking } from "@/server/bookings";
import { getDb } from "@/server/db";
import { handleRouteError } from "@/server/http";

interface Context {
  params: Promise<{ labSlug: string; bookingId: string }>;
}

/** DELETE /api/labs/:labSlug/bookings/:bookingId (cancels an upcoming booking) */
export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { labSlug, bookingId } = await params;
    await cancelBooking(getDb(), labSlug, bookingId);
    return new Response(null, { status: 204 });
  } catch (error) {
    return handleRouteError(error);
  }
}
