import { businessToday } from "@/lib/dates";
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
 *   purchasesTotal = Σ purchase item line totals        (quantity × unit cost paid)
 *
 * Purchases are inventory acquisitions: they are reported separately and are
 * NOT subtracted from gross profit. Operating expenses arrive in a later phase.
 * "Today" is the current business date in Africa/Addis_Ababa, compared with the
 * sale/purchase business date entered on the transaction.
 */

export interface FinancialTotals {
  salesCount: number;
  revenue: string;
  cogs: string;
  grossProfit: string;
  purchasesCount: number;
  purchasesTotal: string;
}

export interface FinancialMetrics {
  /** Business date used for "today", "YYYY-MM-DD". */
  businessDate: string;
  today: FinancialTotals;
  allTime: FinancialTotals;
}

interface Row {
  salesCount: number;
  salesCountToday: number;
  revenue: string;
  revenueToday: string;
  cogs: string;
  cogsToday: string;
  grossProfit: string;
  grossProfitToday: string;
  purchasesCount: number;
  purchasesCountToday: number;
  purchasesTotal: string;
  purchasesTotalToday: string;
}

export async function getFinancialMetrics(now: Date = new Date()): Promise<FinancialMetrics> {
  const today = businessToday(now);
  const [row] = await getDb().$queryRaw<Row[]>`
    WITH sale_totals AS (
      SELECT COALESCE(SUM(i."lineTotal"), 0) AS revenue,
             COALESCE(SUM(i."costTotal"), 0) AS cogs,
             COALESCE(SUM(i."lineTotal") FILTER (WHERE s."saleDate" = ${today}::date), 0) AS revenue_today,
             COALESCE(SUM(i."costTotal") FILTER (WHERE s."saleDate" = ${today}::date), 0) AS cogs_today
        FROM "SaleItem" i JOIN "Sale" s ON s."id" = i."saleId"
    ),
    sale_counts AS (
      SELECT COUNT(*)::int AS total,
             (COUNT(*) FILTER (WHERE "saleDate" = ${today}::date))::int AS today
        FROM "Sale"
    ),
    purchase_totals AS (
      SELECT COALESCE(SUM(i."lineTotal"), 0) AS total,
             COALESCE(SUM(i."lineTotal") FILTER (WHERE p."purchaseDate" = ${today}::date), 0) AS today
        FROM "PurchaseItem" i JOIN "Purchase" p ON p."id" = i."purchaseId"
    ),
    purchase_counts AS (
      SELECT COUNT(*)::int AS total,
             (COUNT(*) FILTER (WHERE "purchaseDate" = ${today}::date))::int AS today
        FROM "Purchase"
    )
    SELECT sc.total                                                   AS "salesCount",
           sc.today                                                   AS "salesCountToday",
           st.revenue::numeric(20, 2)::text                           AS "revenue",
           st.revenue_today::numeric(20, 2)::text                     AS "revenueToday",
           st.cogs::numeric(20, 2)::text                              AS "cogs",
           st.cogs_today::numeric(20, 2)::text                        AS "cogsToday",
           (st.revenue - st.cogs)::numeric(20, 2)::text               AS "grossProfit",
           (st.revenue_today - st.cogs_today)::numeric(20, 2)::text   AS "grossProfitToday",
           pc.total                                                   AS "purchasesCount",
           pc.today                                                   AS "purchasesCountToday",
           pt.total::numeric(20, 2)::text                             AS "purchasesTotal",
           pt.today::numeric(20, 2)::text                             AS "purchasesTotalToday"
      FROM sale_totals st, sale_counts sc, purchase_totals pt, purchase_counts pc`;

  const r = row as Row;
  return {
    businessDate: today,
    allTime: {
      salesCount: r.salesCount,
      revenue: r.revenue,
      cogs: r.cogs,
      grossProfit: r.grossProfit,
      purchasesCount: r.purchasesCount,
      purchasesTotal: r.purchasesTotal,
    },
    today: {
      salesCount: r.salesCountToday,
      revenue: r.revenueToday,
      cogs: r.cogsToday,
      grossProfit: r.grossProfitToday,
      purchasesCount: r.purchasesCountToday,
      purchasesTotal: r.purchasesTotalToday,
    },
  };
}

export async function getRecentSales(limit = 5): Promise<SaleSummaryDto[]> {
  return (await listSales({ q: undefined, from: undefined, to: undefined, sort: "newest", page: 1, pageSize: limit })).items;
}

export async function getRecentPurchases(limit = 5): Promise<PurchaseSummaryDto[]> {
  return (await listPurchases({ q: undefined, from: undefined, to: undefined, supplierId: undefined, sort: "newest", page: 1, pageSize: limit })).items;
}
