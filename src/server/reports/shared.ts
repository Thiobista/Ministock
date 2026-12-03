import { Prisma } from "@/generated/prisma/client";
import { resolvePeriod, type ResolvedPeriod } from "@/lib/report-periods";
import type { DbClient } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { ApiError } from "@/server/http/responses";
import { type Page, toPage } from "@/server/pagination";

/**
 * Shared report infrastructure. Reports are read-only: they never write to
 * the database. Each report runs its summary and row queries inside ONE
 * read-only REPEATABLE READ transaction, so the totals and the rows come from
 * the same database snapshot even while sales or expenses are being recorded.
 */

export type ReportTx = Prisma.TransactionClient;

export function readSnapshot<T>(work: (tx: ReportTx) => Promise<T>): Promise<T> {
  return getDb().$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return work(tx);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 },
  );
}

/** Upper bound for one CSV export; larger exports must be narrowed with filters. */
export const MAX_EXPORT_ROWS = 20_000;

export function assertExportable(total: number): void {
  if (total > MAX_EXPORT_ROWS) {
    throw new ApiError(
      422,
      "EXPORT_TOO_LARGE",
      `This export would contain ${total.toLocaleString("en-US")} rows; the limit is ${MAX_EXPORT_ROWS.toLocaleString("en-US")}. Narrow the date range or filters.`,
    );
  }
}

/** Rows to fetch: one page for the screen, or every matching row (bounded) for CSV. */
export function rowWindow(mode: ReportMode, page: number, pageSize: number, total: number): { take: number; skip: number } {
  if (mode === "export") {
    assertExportable(total);
    return { take: Math.max(total, 1), skip: 0 };
  }
  return { take: pageSize, skip: (page - 1) * pageSize };
}

export type ReportMode = "page" | "export";

export interface ReportOptions {
  mode?: ReportMode;
  /** Clock for period presets (tests). */
  now?: Date;
}

/** A report's detail rows: one page on screen, all rows in an export. */
export type ReportRows<T> = Page<T>;

export function rowsPage<T>(items: T[], total: number, query: { page: number; pageSize: number }, mode: ReportMode): ReportRows<T> {
  return mode === "export" ? toPage(items, total, 1, Math.max(total, 1)) : toPage(items, total, query.page, query.pageSize);
}

export function periodOf(query: { period?: ResolvedPeriod["period"]; from?: string; to?: string }, now?: Date): ResolvedPeriod {
  return resolvePeriod(query, now);
}

/** ILIKE pattern for a user search term, with %, _ and \ escaped (matched literally). */
export function containsPattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, "\\$&")}%`;
}

/** Inclusive date-column bounds as a SQL condition (or TRUE when unbounded). */
export function dateBetween(column: Prisma.Sql, range: { from: string | null; to: string | null }): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (range.from) parts.push(Prisma.sql`${column} >= ${range.from}::date`);
  if (range.to) parts.push(Prisma.sql`${column} <= ${range.to}::date`);
  return parts.length ? Prisma.join(parts, " AND ") : Prisma.sql`TRUE`;
}

export function and(conditions: Prisma.Sql[]): Prisma.Sql {
  return conditions.length ? Prisma.join(conditions, " AND ") : Prisma.sql`TRUE`;
}

/** part / whole × 100 with 1 decimal, exact Decimal arithmetic; null when whole is zero. */
export function percentOf(part: string, whole: string): string | null {
  const total = new Prisma.Decimal(whole);
  if (total.isZero()) return null;
  return new Prisma.Decimal(part).div(total).mul(100).toFixed(1);
}

/** total / count rounded to 2 decimals (half up), exact; "0.00" when count is zero. */
export function averageOf(total: string, count: number): string {
  return count === 0 ? "0.00" : new Prisma.Decimal(total).div(count).toFixed(2);
}

export type { DbClient };
