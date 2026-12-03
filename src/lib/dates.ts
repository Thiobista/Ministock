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

/** Calendar arithmetic on "YYYY-MM-DD" strings (no time zone involved): addDaysIso("2026-03-01", -1) → "2026-02-28". */
export function addDaysIso(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(isoDate: string): number {
  const day = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Addis Ababa's fixed UTC offset (no daylight saving), used for business-day boundaries. */
export const BUSINESS_UTC_OFFSET = "+03:00";

/** The instant a business day starts: "2026-03-01" → 2026-02-28T21:00:00.000Z. */
export function businessDayStart(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00${BUSINESS_UTC_OFFSET}`);
}

const timestampFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Sortable Addis Ababa timestamp for exports: "2026-12-02 08:05". */
export function formatBusinessTimestamp(date: Date): string {
  const parts = Object.fromEntries(timestampFormatter.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
