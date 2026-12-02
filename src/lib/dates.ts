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

const businessDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's calendar date in Addis Ababa as "YYYY-MM-DD". */
export function businessToday(now: Date = new Date()): string {
  return businessDateFormatter.format(now);
}

export const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written as "YYYY-MM-DD" (rejects 2026-02-30). */
export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const calendarDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/**
 * Business dates (PostgreSQL DATE columns) are calendar dates, not instants:
 * "2026-12-02" → "02 Dec 2026", with no time-zone conversion.
 */
export function formatBusinessDate(isoDate: string): string {
  return isValidIsoDate(isoDate) ? calendarDateFormatter.format(new Date(`${isoDate}T00:00:00Z`)) : isoDate;
}

/** First day of the business month containing `isoDate`: "2026-12-17" → "2026-12-01". */
export function businessMonthStart(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}
