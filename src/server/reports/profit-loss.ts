import { Prisma } from "@/generated/prisma/client";
import { n, renderCsv, t } from "@/lib/csv";
import { formatBusinessTimestamp } from "@/lib/dates";
import { periodSlug, type ResolvedPeriod } from "@/lib/report-periods";
import type { ProfitLossQuery } from "@/lib/validation/reports";
import { type FinancialTotals, getFinancialTotals } from "@/server/transactions/financials";
import { dateBetween, percentOf, periodOf, readSnapshot, type ReportOptions } from "@/server/reports/shared";

/**
 * Profit and loss for a business-date range.
 *
 *   Gross profit        = Sales revenue − Cost of goods sold (sale-time cost snapshots)
 *   Net profit          = Gross profit − Valid operating expenses (voided excluded)
 *   Gross profit margin = Gross profit / Sales revenue × 100
 *   Net profit margin   = Net profit / Sales revenue × 100
 *
 * The figures come from getFinancialTotals, the same function the dashboard
 * uses, so both always agree for the same period. Margins use exact Decimal
 * division (2 decimals, half up) and are null when revenue is zero.
 * Purchases are reported for information only and never reduce profit.
 */

export interface ProfitLossReport {
  range: ResolvedPeriod;
  totals: FinancialTotals;
  /** Percent strings such as "26.67"; null when revenue is zero. */
  grossMargin: string | null;
  netMargin: string | null;
  expensesByCategory: { categoryId: string; name: string; count: number; amount: string; percent: string | null }[];
}

export function marginOf(profit: string, revenue: string): string | null {
  const base = new Prisma.Decimal(revenue);
  return base.isZero() ? null : new Prisma.Decimal(profit).div(base).mul(100).toFixed(2);
}

export async function getProfitLossReport(query: ProfitLossQuery, options: ReportOptions = {}): Promise<ProfitLossReport> {
  const range = periodOf(query, options.now);
  return readSnapshot(async (tx) => {
    const totals = await getFinancialTotals(range.from, range.to, tx);
    const byCategory = await tx.$queryRaw<{ categoryId: string; name: string; count: number; amount: string }[]>`
      SELECT c."id" AS "categoryId", c."name", COUNT(e."id")::int AS "count",
             SUM(e."amount")::numeric(20, 2)::text AS "amount"
        FROM "Expense" e JOIN "ExpenseCategory" c ON c."id" = e."categoryId"
       WHERE e."voidedAt" IS NULL AND ${dateBetween(Prisma.sql`e."expenseDate"`, range)}
       GROUP BY c."id", c."name"
       ORDER BY SUM(e."amount") DESC, c."name"`;
    return {
      range,
      totals,
      grossMargin: marginOf(totals.grossProfit, totals.revenue),
      netMargin: marginOf(totals.netProfit, totals.revenue),
      expensesByCategory: byCategory.map((row) => ({ ...row, percent: percentOf(row.amount, totals.expensesTotal) })),
    };
  });
}

export async function exportProfitLossReport(query: ProfitLossQuery, options: ReportOptions = {}): Promise<{ filename: string; csv: string }> {
  const report = await getProfitLossReport(query, options);
  const x = report.totals;
  const csv = renderCsv({
    title: "MiniStock profit and loss",
    meta: [
      ["Period", report.range.label],
      ["Generated (Addis Ababa)", formatBusinessTimestamp(options.now ?? new Date())],
      ["Currency", "ETB"],
      ["Note", "Purchases are inventory acquisitions and are not subtracted from profit. Voided expenses are excluded."],
    ],
    summary: [
      ["Sales revenue", n(x.revenue)],
      ["Cost of goods sold", n(x.cogs)],
      ["Gross profit", n(x.grossProfit)],
      ["Gross profit margin (%)", n(report.grossMargin)],
      ["Operating expenses", n(x.expensesTotal)],
      ["Net profit", n(x.netProfit)],
      ["Net profit margin (%)", n(report.netMargin)],
      ["Number of sales", n(x.salesCount)],
      ["Number of valid expenses", n(x.expensesCount)],
      ["Purchases (information only)", n(x.purchasesTotal)],
    ],
    table: {
      headers: ["Operating expenses by category", "Count", "Amount (ETB)", "Share (%)"],
      rows: report.expensesByCategory.map((c) => [t(c.name), n(c.count), n(c.amount), n(c.percent)]),
    },
  });
  return { filename: `profit-and-loss_${periodSlug(report.range)}.csv`, csv };
}
