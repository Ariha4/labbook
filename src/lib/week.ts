/**
 * Start of the ISO week (Monday 00:00 UTC) after the given instant.
 *
 * Used by the seed script so demo bookings always land in the coming week,
 * whatever day it is run. Always strictly after `now`: on a Monday it returns
 * the following Monday, so seeded bookings are never in the past.
 */
export function nextMondayUtc(now: Date): Date {
  const day = now.getUTCDay(); // 0 = Sunday, 1 = Monday, ...
  const daysAhead = (8 - day) % 7 || 7;
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysAhead),
  );
}

/** `base` shifted by whole days and hours, in UTC. */
export function atOffset(base: Date, days: number, hours: number): Date {
  return new Date(base.getTime() + (days * 24 + hours) * 60 * 60 * 1000);
}
