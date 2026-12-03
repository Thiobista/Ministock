import { Prisma } from "@/generated/prisma/client";
import { n, renderCsv, t } from "@/lib/csv";
import { formatBusinessTimestamp } from "@/lib/dates";
import { periodSlug, type ResolvedPeriod } from "@/lib/report-periods";
import { formatReference, parseReferenceNumber, PURCHASE_PREFIX } from "@/lib/references";
import type { PurchaseReportQuery } from "@/lib/validation/reports";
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
 * Purchase report: stock acquisitions from recorded purchase items (unit cost
 * paid at the time, never the current cost price). Purchases are inventory,
 * not operating expenses: nothing here feeds into profit.
 */

export interface PurchaseReportSummary {
  purchaseCount: number;
  totalQuantity: number;
  totalAmount: string;
  /** totalAmount / purchaseCount */
  averagePurchaseValue: string;
}

export interface PurchaseReportRow {
  id: string;
  reference: string;
  purchaseDate: string;
  supplierName: string | null;
  itemCount: number;
  totalQuantity: number;
  totalAmount: string;
}

export interface PurchaseReport {
  range: ResolvedPeriod;
  summary: PurchaseReportSummary;
  rows: ReportRows<PurchaseReportRow>;
}

const ORDER: Record<PurchaseReportQuery["sort"], Prisma.Sql> = {
  newest: Prisma.sql`p."purchaseDate" DESC, p."number" DESC`,
  oldest: Prisma.sql`p."purchaseDate" ASC, p."number" ASC`,
  amount_desc: Prisma.sql`amount_sort DESC, p."number" DESC`,
  quantity_desc: Prisma.sql`quantity_sort DESC, p."number" DESC`,
};

export async function getPurchaseReport(query: PurchaseReportQuery, options: ReportOptions = {}): Promise<PurchaseReport> {
  const mode = options.mode ?? "page";
  const range = periodOf(query, options.now);
  const conditions = [dateBetween(Prisma.sql`p."purchaseDate"`, range)];
  if (query.q) conditions.push(Prisma.sql`p."number" = ${parseReferenceNumber(PURCHASE_PREFIX, query.q) ?? -1}`);
  if (query.supplierId) conditions.push(Prisma.sql`p."supplierId" = ${query.supplierId}`);
  const where = and(conditions);

  return readSnapshot(async (tx) => {
    const [summary] = await tx.$queryRaw<{ purchaseCount: number; totalQuantity: string; totalAmount: string }[]>`
      SELECT COUNT(DISTINCT p."id")::int                          AS "purchaseCount",
             COALESCE(SUM(i."quantity"), 0)::text                 AS "totalQuantity",
             COALESCE(SUM(i."lineTotal"), 0)::numeric(20, 2)::text AS "totalAmount"
        FROM "Purchase" p JOIN "PurchaseItem" i ON i."purchaseId" = p."id"
       WHERE ${where}`;
    const totals = summary as NonNullable<typeof summary>;
    const window = rowWindow(mode, query.page, query.pageSize, totals.purchaseCount);

    const rows = await tx.$queryRaw<{ id: string; number: number; purchaseDate: string; supplierName: string | null; itemCount: number; totalQuantity: string; totalAmount: string }[]>`
      SELECT p."id", p."number", p."purchaseDate"::text AS "purchaseDate", sup."name" AS "supplierName",
             COUNT(i."id")::int                        AS "itemCount",
             SUM(i."quantity")                         AS quantity_sort,
             SUM(i."quantity")::text                   AS "totalQuantity",
             SUM(i."lineTotal")                        AS amount_sort,
             SUM(i."lineTotal")::numeric(20, 2)::text  AS "totalAmount"
        FROM "Purchase" p
        JOIN "PurchaseItem" i ON i."purchaseId" = p."id"
        LEFT JOIN "Supplier" sup ON sup."id" = p."supplierId"
       WHERE ${where}
       GROUP BY p."id", sup."name"
       ORDER BY ${ORDER[query.sort]}
       LIMIT ${window.take} OFFSET ${window.skip}`;

    return {
      range,
      summary: {
        purchaseCount: totals.purchaseCount,
        totalQuantity: Number(totals.totalQuantity),
        totalAmount: totals.totalAmount,
        averagePurchaseValue: averageOf(totals.totalAmount, totals.purchaseCount),
      },
      rows: rowsPage(
        rows.map((r) => ({
          id: r.id,
          reference: formatReference(PURCHASE_PREFIX, r.number),
          purchaseDate: r.purchaseDate,
          supplierName: r.supplierName,
          itemCount: r.itemCount,
          totalQuantity: Number(r.totalQuantity),
          totalAmount: r.totalAmount,
        })),
        totals.purchaseCount,
        query,
        mode,
      ),
    };
  });
}

export async function exportPurchaseReport(query: PurchaseReportQuery, options: ReportOptions = {}): Promise<{ filename: string; csv: string }> {
  const report = await getPurchaseReport(query, { ...options, mode: "export" });
  const s = report.summary;
  const csv = renderCsv({
    title: "MiniStock purchase report",
    meta: [
      ["Period", report.range.label],
      ["Filters", [query.q ? `reference "${query.q}"` : null, query.supplierId ? "one supplier" : null].filter(Boolean).join("; ") || "none"],
      ["Generated (Addis Ababa)", formatBusinessTimestamp(options.now ?? new Date())],
      ["Currency", "ETB"],
      ["Note", "Purchases are inventory acquisitions, not operating expenses; they are not subtracted from profit."],
    ],
    summary: [
      ["Number of purchases", n(s.purchaseCount)],
      ["Total quantity purchased", n(s.totalQuantity)],
      ["Total purchase amount", n(s.totalAmount)],
      ["Average purchase value", n(s.averagePurchaseValue)],
    ],
    table: {
      headers: ["Reference", "Purchase date", "Supplier", "Items", "Total quantity", "Total amount (ETB)"],
      rows: report.rows.items.map((r) => [t(r.reference), t(r.purchaseDate), t(r.supplierName ?? ""), n(r.itemCount), n(r.totalQuantity), n(r.totalAmount)]),
    },
  });
  return { filename: `purchase-report_${periodSlug(report.range)}.csv`, csv };
}
