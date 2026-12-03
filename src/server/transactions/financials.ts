import { businessMonthStart, businessToday } from "@/lib/dates";
import type { DbClient } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listPurchases, type PurchaseSummaryDto } from "@/server/transactions/purchases";
import { listSales, type SaleSummaryDto } from "@/server/transactions/sales";

/**
 * Financial figures, computed by PostgreSQL in exact `numeric` arithmetic and
 * returned as decimal strings:
 *
 *   revenue        = Σ sale item line totals            (quantity × unit price snapshot)
 *   cogs           = Σ sale item cost totals            (quantity × unit cost snapshot)
 *   grossProfit    = revenue − cogs
 *   expensesTotal  = Σ amount of expenses NOT voided    (operating expenses)
 *   netProfit      = grossProfit − expensesTotal
 *   purchasesTotal = Σ purchase item line totals        (quantity × unit cost paid)
 *
 * Purchases are inventory acquisitions: they are reported separately and are
 * NEVER subtracted from gross or net profit (their cost reaches profit through
 * COGS when the goods are sold). Voided expenses are excluded everywhere.
 *
 * Periods use business dates in Africa/Addis_Ababa, compared with the date
 * entered on each sale, purchase and expense (PostgreSQL DATE columns):
 *   today     = the current business date
 *   thisMonth = first day of the current business month … today
 *   allTime   = no bounds
 */

export interface FinancialTotals {
  salesCount: number;
  revenue: string;
  cogs: string;
  grossProfit: string;
  expensesCount: number;
  expensesTotal: string;
  netProfit: string;
  purchasesCount: number;
  purchasesTotal: string;
}

export interface FinancialMetrics {
  /** Business date used for "today", "YYYY-MM-DD". */
  businessDate: string;
  /** First day of the current business month, "YYYY-MM-DD". */
  monthStart: string;
  today: FinancialTotals;
  thisMonth: FinancialTotals;
  allTime: FinancialTotals;
}

/**
 * Totals for business dates in [from, to] (inclusive); null means unbounded.
 * The single source of these figures for the dashboard AND the profit & loss
 * report (pass a transaction client to read inside a report snapshot).
 */
export async function getFinancialTotals(from: string | null, to: string | null, db: DbClient = getDb()): Promise<FinancialTotals> {
  const [row] = await db.$queryRaw<FinancialTotals[]>`
    WITH sales AS (
      SELECT COALESCE(SUM(i."lineTotal"), 0) AS revenue,
             COALESCE(SUM(i."costTotal"), 0) AS cogs
        FROM "SaleItem" i JOIN "Sale" s ON s."id" = i."saleId"
       WHERE (${from}::date IS NULL OR s."saleDate" >= ${from}::date)
         AND (${to}::date IS NULL OR s."saleDate" <= ${to}::date)
    ),
    sale_count AS (
      SELECT COUNT(*)::int AS n FROM "Sale"
       WHERE (${from}::date IS NULL OR "saleDate" >= ${from}::date)
         AND (${to}::date IS NULL OR "saleDate" <= ${to}::date)
    ),
    expenses AS (
      SELECT COALESCE(SUM("amount"), 0) AS total, COUNT(*)::int AS n
        FROM "Expense"
       WHERE "voidedAt" IS NULL
         AND (${from}::date IS NULL OR "expenseDate" >= ${from}::date)
         AND (${to}::date IS NULL OR "expenseDate" <= ${to}::date)
    ),
    purchases AS (
      SELECT COALESCE(SUM(i."lineTotal"), 0) AS total
        FROM "PurchaseItem" i JOIN "Purchase" p ON p."id" = i."purchaseId"
       WHERE (${from}::date IS NULL OR p."purchaseDate" >= ${from}::date)
         AND (${to}::date IS NULL OR p."purchaseDate" <= ${to}::date)
    ),
    purchase_count AS (
      SELECT COUNT(*)::int AS n FROM "Purchase"
       WHERE (${from}::date IS NULL OR "purchaseDate" >= ${from}::date)
         AND (${to}::date IS NULL OR "purchaseDate" <= ${to}::date)
    )
    SELECT sc.n                                                    AS "salesCount",
           s.revenue::numeric(20, 2)::text                         AS "revenue",
           s.cogs::numeric(20, 2)::text                            AS "cogs",
           (s.revenue - s.cogs)::numeric(20, 2)::text              AS "grossProfit",
           e.n                                                     AS "expensesCount",
           e.total::numeric(20, 2)::text                           AS "expensesTotal",
           (s.revenue - s.cogs - e.total)::numeric(20, 2)::text    AS "netProfit",
           pc.n                                                    AS "purchasesCount",
           p.total::numeric(20, 2)::text                           AS "purchasesTotal"
      FROM sales s, sale_count sc, expenses e, purchases p, purchase_count pc`;
  return row as FinancialTotals;
}

export async function getFinancialMetrics(now: Date = new Date()): Promise<FinancialMetrics> {
  const today = businessToday(now);
  const monthStart = businessMonthStart(today);
  const [todayTotals, thisMonth, allTime] = await Promise.all([
    getFinancialTotals(today, today),
    getFinancialTotals(monthStart, today),
    getFinancialTotals(null, null),
  ]);
  return { businessDate: today, monthStart, today: todayTotals, thisMonth, allTime };
}

export async function getRecentSales(limit = 5): Promise<SaleSummaryDto[]> {
  return (await listSales({ q: undefined, from: undefined, to: undefined, sort: "newest", page: 1, pageSize: limit })).items;
}

export async function getRecentPurchases(limit = 5): Promise<PurchaseSummaryDto[]> {
  return (await listPurchases({ q: undefined, from: undefined, to: undefined, supplierId: undefined, sort: "newest", page: 1, pageSize: limit })).items;
}
