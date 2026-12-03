import { Prisma } from "@/generated/prisma/client";
import { formatBusinessTimestamp } from "@/lib/dates";
import { n, renderCsv, t } from "@/lib/csv";
import { periodSlug, type ResolvedPeriod } from "@/lib/report-periods";
import { formatReference, parseReferenceNumber, SALE_PREFIX } from "@/lib/references";
import type { SalesReportQuery } from "@/lib/validation/reports";
import {
  and,
  averageOf,
  dateBetween,
  periodOf,
  readSnapshot,
  type ReportOptions,
  type ReportRows,
  rowsPage,
  rowWindow,
} from "@/server/reports/shared";

/**
 * Sales report. Every amount comes from the sale items' snapshots recorded at
 * the time of sale (unit price, unit cost, line total, cost total), so changing
 * a product's prices later never changes this report. Without a product or
 * reference filter, revenue/COGS/gross profit equal the dashboard figures for
 * the same period (both sum SaleItem.lineTotal / costTotal by Sale.saleDate).
 *
 * With a product filter, amounts cover only that product's lines in the
 * matching sales.
 */

export interface SalesReportSummary {
  salesCount: number;
  itemsSold: number;
  revenue: string;
  cogs: string;
  grossProfit: string;
  /** revenue / salesCount */
  averageSaleValue: string;
}

export interface SalesReportRow {
  id: string;
  reference: string;
  saleDate: string;
  /** "Coke 500ml × 2; Fanta × 1" */
  items: string;
  lineCount: number;
  quantity: number;
  revenue: string;
  cost: string;
  grossProfit: string;
}

export interface SalesReport {
  range: ResolvedPeriod;
  summary: SalesReportSummary;
  rows: ReportRows<SalesReportRow>;
}

const ORDER: Record<SalesReportQuery["sort"], Prisma.Sql> = {
  newest: Prisma.sql`s."saleDate" DESC, s."number" DESC`,
  oldest: Prisma.sql`s."saleDate" ASC, s."number" ASC`,
  revenue_desc: Prisma.sql`revenue_sort DESC, s."number" DESC`,
  profit_desc: Prisma.sql`profit DESC, s."number" DESC`,
};

export async function getSalesReport(query: SalesReportQuery, options: ReportOptions = {}): Promise<SalesReport> {
  const mode = options.mode ?? "page";
  const range = periodOf(query, options.now);
  const conditions = [dateBetween(Prisma.sql`s."saleDate"`, range)];
  if (query.q) conditions.push(Prisma.sql`s."number" = ${parseReferenceNumber(SALE_PREFIX, query.q) ?? -1}`);
  if (query.productId) conditions.push(Prisma.sql`i."productId" = ${query.productId}`);
  const where = and(conditions);

  return readSnapshot(async (tx) => {
    const [summary] = await tx.$queryRaw<(Omit<SalesReportSummary, "averageSaleValue" | "itemsSold"> & { itemsSold: string })[]>`
      SELECT COUNT(DISTINCT s."id")::int                                              AS "salesCount",
             COALESCE(SUM(i."quantity"), 0)::text                                     AS "itemsSold",
             COALESCE(SUM(i."lineTotal"), 0)::numeric(20, 2)::text                    AS "revenue",
             COALESCE(SUM(i."costTotal"), 0)::numeric(20, 2)::text                    AS "cogs",
             COALESCE(SUM(i."lineTotal" - i."costTotal"), 0)::numeric(20, 2)::text    AS "grossProfit"
        FROM "Sale" s JOIN "SaleItem" i ON i."saleId" = s."id"
       WHERE ${where}`;
    const totals = summary as NonNullable<typeof summary>;
    const window = rowWindow(mode, query.page, query.pageSize, totals.salesCount);

    const rows = await tx.$queryRaw<(Omit<SalesReportRow, "reference" | "quantity"> & { number: number; quantity: string })[]>`
      SELECT s."id", s."number", s."saleDate"::text                                  AS "saleDate",
             COUNT(i."id")::int                                                       AS "lineCount",
             SUM(i."quantity")::text                                                  AS "quantity",
             SUM(i."lineTotal")::numeric(20, 2)                                       AS revenue_sort,
             SUM(i."lineTotal")::numeric(20, 2)::text                                 AS "revenue",
             SUM(i."costTotal")::numeric(20, 2)::text                                 AS "cost",
             SUM(i."lineTotal" - i."costTotal")::numeric(20, 2)                       AS profit,
             SUM(i."lineTotal" - i."costTotal")::numeric(20, 2)::text                 AS "grossProfit",
             string_agg(i."productName" || ' × ' || i."quantity", '; ' ORDER BY i."productName", i."productSku") AS "items"
        FROM "Sale" s JOIN "SaleItem" i ON i."saleId" = s."id"
       WHERE ${where}
       GROUP BY s."id"
       ORDER BY ${ORDER[query.sort]}
       LIMIT ${window.take} OFFSET ${window.skip}`;

    return {
      range,
      summary: {
        ...totals,
        itemsSold: Number(totals.itemsSold),
        averageSaleValue: averageOf(totals.revenue, totals.salesCount),
      },
      rows: rowsPage(
        rows.map((r) => ({
          id: r.id,
          reference: formatReference(SALE_PREFIX, r.number),
          saleDate: r.saleDate,
          items: r.items,
          lineCount: r.lineCount,
          quantity: Number(r.quantity),
          revenue: r.revenue,
          cost: r.cost,
          grossProfit: r.grossProfit,
        })),
        totals.salesCount,
        query,
        mode,
      ),
    };
  });
}

export async function exportSalesReport(query: SalesReportQuery, options: ReportOptions = {}): Promise<{ filename: string; csv: string }> {
  const report = await getSalesReport(query, { ...options, mode: "export" });
  const s = report.summary;
  const csv = renderCsv({
    title: "MiniStock sales report",
    meta: [
      ["Period", report.range.label],
      ["Filters", describeFilters(query)],
      ["Generated (Addis Ababa)", formatBusinessTimestamp(options.now ?? new Date())],
      ["Currency", "ETB"],
    ],
    summary: [
      ["Number of sales", n(s.salesCount)],
      ["Items sold", n(s.itemsSold)],
      ["Sales revenue", n(s.revenue)],
      ["Cost of goods sold", n(s.cogs)],
      ["Gross profit", n(s.grossProfit)],
      ["Average sale value", n(s.averageSaleValue)],
    ],
    table: {
      headers: ["Reference", "Sale date", "Items", "Lines", "Quantity", "Revenue (ETB)", "Cost (ETB)", "Gross profit (ETB)"],
      rows: report.rows.items.map((r) => [t(r.reference), t(r.saleDate), t(r.items), n(r.lineCount), n(r.quantity), n(r.revenue), n(r.cost), n(r.grossProfit)]),
    },
  });
  return { filename: `sales-report_${periodSlug(report.range)}.csv`, csv };
}

function describeFilters(query: SalesReportQuery): string {
  const parts = [query.q ? `reference "${query.q}"` : null, query.productId ? "one product (amounts cover that product's lines only)" : null];
  return parts.filter(Boolean).join("; ") || "none";
}
