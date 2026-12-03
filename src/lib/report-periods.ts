import { addDaysIso, businessMonthStart, businessToday, formatBusinessDate, isoWeekday } from "@/lib/dates";

/**
 * Report periods, resolved to inclusive business-date ranges in
 * Africa/Addis_Ababa (via the shared businessToday helper). Weeks start on Monday.
 */

export const REPORT_PERIODS = ["today", "yesterday", "this_week", "this_month", "last_month", "all", "custom"] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
export const DEFAULT_REPORT_PERIOD: ReportPeriod = "this_month";

export const REPORT_PERIOD_LABELS: Record<ReportPeriod, string> = {
  today: "Today",
  yesterday: "Yesterday",
  this_week: "This week",
  this_month: "This month",
  last_month: "Last month",
  all: "All time",
  custom: "Custom range",
};

export interface ResolvedPeriod {
  period: ReportPeriod;
  /** Inclusive bounds "YYYY-MM-DD"; null = unbounded. */
  from: string | null;
  to: string | null;
  /** e.g. "This month · 01 Dec 2026 – 02 Dec 2026" */
  label: string;
}

/**
 * Explicit from/to dates always win (a custom range); otherwise the preset is
 * used. Callers validate that a custom range has at least one bound and from ≤ to.
 */
export function resolvePeriod(input: { period?: ReportPeriod; from?: string; to?: string }, now: Date = new Date()): ResolvedPeriod {
  if (input.from || input.to) return withLabel("custom", input.from ?? null, input.to ?? null);
  const period = input.period && input.period !== "custom" ? input.period : DEFAULT_REPORT_PERIOD;
  const today = businessToday(now);
  switch (period) {
    case "today":
      return withLabel(period, today, today);
    case "yesterday": {
      const yesterday = addDaysIso(today, -1);
      return withLabel(period, yesterday, yesterday);
    }
    case "this_week":
      return withLabel(period, addDaysIso(today, 1 - isoWeekday(today)), today);
    case "this_month":
      return withLabel(period, businessMonthStart(today), today);
    case "last_month": {
      const lastDay = addDaysIso(businessMonthStart(today), -1);
      return withLabel(period, businessMonthStart(lastDay), lastDay);
    }
    default:
      return withLabel("all", null, null);
  }
}

function withLabel(period: ReportPeriod, from: string | null, to: string | null): ResolvedPeriod {
  const name = REPORT_PERIOD_LABELS[period];
  let range: string;
  if (from && to) range = from === to ? formatBusinessDate(from) : `${formatBusinessDate(from)} – ${formatBusinessDate(to)}`;
  else if (from) range = `from ${formatBusinessDate(from)}`;
  else if (to) range = `up to ${formatBusinessDate(to)}`;
  else range = "all dates";
  return { period, from, to, label: `${name} · ${range}` };
}

/** Short slug for export file names: "2026-12-01_2026-12-31", "all-time", "from-2026-01-01". */
export function periodSlug(range: { from: string | null; to: string | null }): string {
  if (range.from && range.to) return range.from === range.to ? range.from : `${range.from}_${range.to}`;
  if (range.from) return `from-${range.from}`;
  if (range.to) return `to-${range.to}`;
  return "all-time";
}
