/**
 * All timestamps are stored as timestamptz (absolute instants). Everything
 * shown to people is rendered in the business time zone.
 * Africa/Addis_Ababa is UTC+03:00 all year (no daylight saving).
 */
export const BUSINESS_TIME_ZONE = "Africa/Addis_Ababa";

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** e.g. "02 Dec 2026, 08:00" (Addis Ababa time). */
export function formatBusinessDateTime(date: Date): string {
  return dateTimeFormatter.format(date);
}
