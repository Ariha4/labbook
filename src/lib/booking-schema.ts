/**
 * Validation for booking API input.
 *
 * Times arrive as ISO 8601 strings and must carry a timezone offset (see
 * `parseInstant`), so "09:00" can never mean different instants on different
 * servers. They are parsed into `Date`s here, and the rest of the code only
 * ever sees instants.
 */
import { z } from "zod";
import { InvalidTimeRangeError, parseInstant } from "./time-range";

/** Longest single booking. Long enough for a multi-day run, short enough to stop
 * someone reserving an instrument for the semester by accident. */
export const MAX_BOOKING_DAYS = 7;
/** Longest window the list endpoint returns at once (a calendar month view plus margin). */
export const MAX_LIST_WINDOW_DAYS = 62;
export const PURPOSE_MAX = 500;

const DAY_MS = 24 * 60 * 60 * 1000;

function instant(field: string) {
  return z.string().transform((value, ctx) => {
    try {
      return parseInstant(value, field);
    } catch (error) {
      if (!(error instanceof InvalidTimeRangeError)) throw error;
      ctx.addIssue({ code: "custom", message: error.message });
      return z.NEVER;
    }
  });
}

/** Adds an issue on `endField` unless end is after start and within `maxDays`. */
function checkRange(
  start: Date,
  end: Date,
  endField: string,
  maxDays: number,
  ctx: z.RefinementCtx,
) {
  const length = end.getTime() - start.getTime();
  if (length <= 0) {
    ctx.addIssue({
      code: "custom",
      path: [endField],
      message: `${endField} must be after the start`,
    });
  } else if (length > maxDays * DAY_MS) {
    ctx.addIssue({
      code: "custom",
      path: [endField],
      message: `range must be at most ${maxDays} days`,
    });
  }
}

export const createBookingSchema = z
  .strictObject({
    // Stand-in for the signed-in user until the auth milestone, which will take
    // this from the session instead of trusting the request body.
    userId: z.string().trim().min(1, "userId is required"),
    startsAt: instant("startsAt"),
    endsAt: instant("endsAt"),
    purpose: z
      .string()
      .trim()
      .max(PURPOSE_MAX, `purpose must be at most ${PURPOSE_MAX} characters`)
      .nullable()
      .optional()
      .transform((value) => (value === "" ? null : value)),
  })
  .superRefine((body, ctx) =>
    checkRange(body.startsAt, body.endsAt, "endsAt", MAX_BOOKING_DAYS, ctx),
  );

export const listBookingsQuerySchema = z
  .strictObject({ from: instant("from"), to: instant("to") })
  .superRefine((query, ctx) =>
    checkRange(query.from, query.to, "to", MAX_LIST_WINDOW_DAYS, ctx),
  );

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type ListBookingsQuery = z.infer<typeof listBookingsQuerySchema>;
