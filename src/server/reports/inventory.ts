import { Prisma } from "@/generated/prisma/client";
import { n, renderCsv, t } from "@/lib/csv";
import { formatBusinessTimestamp } from "@/lib/dates";
import type { InventoryReportQuery } from "@/lib/validation/reports";
import { type StockStatus, stockStatusOf } from "@/server/inventory/products";
import { and, containsPattern, readSnapshot, type ReportOptions, type ReportRows, rowsPage, rowWindow } from "@/server/reports/shared";

/**
 * Current inventory position, valued from live product rows:
 *
 *   Inventory cost value  = quantity × current cost price
 *   Potential sales value = quantity × current selling price
 *     (what the stock would bring in at today's prices; NOT realized revenue or profit)
 *
 * Summary totals cover ACTIVE products only (matching the dashboard); the
 * status filter lets archived products be listed and inspected without
 * entering the totals. Low stock = quantity ≤ minimum (includes out of stock),
 * out of stock = quantity 0, the same rules as the dashboard and product list.
 * Purely read-only: quantities and the stock ledger are never touched.
 */

export interface InventoryReportSummary {
  activeProducts: number;
  totalUnits: number;
  costValue: string;
  salesValue: string;
  lowStockProducts: number;
  outOfStockProducts: number;
  /** Archived products matching the filters (excluded from the totals above). */
  archivedProducts: number;
}

export interface InventoryReportRow {
  id: string;
  name: string;
  sku: string;
  categoryName: string;
  quantity: number;
  minStockLevel: number;
  costPrice: string;
  sellingPrice: string;
  costValue: string;
  salesValue: string;
  stockStatus: StockStatus;
  isActive: boolean;
}

export interface InventoryReport {
  summary: InventoryReportSummary;
  rows: ReportRows<InventoryReportRow>;
}

const ORDER: Record<InventoryReportQuery["sort"], Prisma.Sql> = {
  name: Prisma.sql`p."name" ASC, p."sku" ASC`,
  sku: Prisma.sql`p."sku" ASC`,
  quantity: Prisma.sql`p."quantity" ASC, p."name" ASC`,
  cost_value_desc: Prisma.sql`cost_sort DESC, p."name" ASC`,
  sales_value_desc: Prisma.sql`sales_sort DESC, p."name" ASC`,
};

const STOCK: Record<InventoryReportQuery["stock"], Prisma.Sql> = {
  all: Prisma.sql`TRUE`,
  in: Prisma.sql`p."quantity" > p."minStockLevel"`,
  low: Prisma.sql`p."quantity" <= p."minStockLevel"`,
  out: Prisma.sql`p."quantity" = 0`,
};

export async function getInventoryReport(query: InventoryReportQuery, options: ReportOptions = {}): Promise<InventoryReport> {
  const mode = options.mode ?? "page";
  const filters = [STOCK[query.stock]];
  if (query.q) {
    const pattern = containsPattern(query.q);
    filters.push(Prisma.sql`(p."name" ILIKE ${pattern} OR p."sku" ILIKE ${pattern})`);
  }
  if (query.categoryId) filters.push(Prisma.sql`p."categoryId" = ${query.categoryId}`);
  const statusFilter =
    query.status === "all" ? Prisma.sql`TRUE` : query.status === "active" ? Prisma.sql`p."isActive"` : Prisma.sql`NOT p."isActive"`;
  const listed = and([...filters, statusFilter]);
  const matching = and(filters);

  return readSnapshot(async (tx) => {
    const [summary] = await tx.$queryRaw<(Omit<InventoryReportSummary, "totalUnits"> & { totalUnits: string; listedCount: number })[]>`
      SELECT (COUNT(*) FILTER (WHERE p."isActive"))::int                                                        AS "activeProducts",
             COALESCE(SUM(p."quantity") FILTER (WHERE p."isActive"), 0)::text                                     AS "totalUnits",
             COALESCE(SUM(p."quantity" * p."costPrice") FILTER (WHERE p."isActive"), 0)::numeric(20, 2)::text    AS "costValue",
             COALESCE(SUM(p."quantity" * p."sellingPrice") FILTER (WHERE p."isActive"), 0)::numeric(20, 2)::text AS "salesValue",
             (COUNT(*) FILTER (WHERE p."isActive" AND p."quantity" <= p."minStockLevel"))::int                  AS "lowStockProducts",
             (COUNT(*) FILTER (WHERE p."isActive" AND p."quantity" = 0))::int                                    AS "outOfStockProducts",
             (COUNT(*) FILTER (WHERE NOT p."isActive"))::int                                                     AS "archivedProducts",
             (COUNT(*) FILTER (WHERE ${statusFilter}))::int                                                       AS "listedCount"
        FROM "Product" p
       WHERE ${matching}`;
    const totals = summary as NonNullable<typeof summary>;
    const window = rowWindow(mode, query.page, query.pageSize, totals.listedCount);

    const rows = await tx.$queryRaw<(Omit<InventoryReportRow, "stockStatus">)[]>`
      SELECT p."id", p."name", p."sku", c."name" AS "categoryName", p."quantity", p."minStockLevel",
             p."costPrice"::text AS "costPrice", p."sellingPrice"::text AS "sellingPrice",
             (p."quantity" * p."costPrice")                          AS cost_sort,
             (p."quantity" * p."costPrice")::numeric(20, 2)::text    AS "costValue",
             (p."quantity" * p."sellingPrice")                       AS sales_sort,
             (p."quantity" * p."sellingPrice")::numeric(20, 2)::text AS "salesValue",
             p."isActive"
        FROM "Product" p JOIN "Category" c ON c."id" = p."categoryId"
       WHERE ${listed}
       ORDER BY ${ORDER[query.sort]}
       LIMIT ${window.take} OFFSET ${window.skip}`;

    return {
      summary: {
        activeProducts: totals.activeProducts,
        totalUnits: Number(totals.totalUnits),
        costValue: totals.costValue,
        salesValue: totals.salesValue,
        lowStockProducts: totals.lowStockProducts,
        outOfStockProducts: totals.outOfStockProducts,
        archivedProducts: totals.archivedProducts,
      },
      rows: rowsPage(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          sku: r.sku,
          categoryName: r.categoryName,
          quantity: r.quantity,
          minStockLevel: r.minStockLevel,
          costPrice: r.costPrice,
          sellingPrice: r.sellingPrice,
          costValue: r.costValue,
          salesValue: r.salesValue,
          isActive: r.isActive,
          stockStatus: stockStatusOf(r.quantity, r.minStockLevel),
        })),
        totals.listedCount,
        query,
        mode,
      ),
    };
  });
}

const STATUS_LABELS: Record<StockStatus, string> = { in: "In stock", low: "Low stock", out: "Out of stock" };

export async function exportInventoryReport(query: InventoryReportQuery, options: ReportOptions = {}): Promise<{ filename: string; csv: string }> {
  const now = options.now ?? new Date();
  const report = await getInventoryReport(query, { ...options, mode: "export" });
  const s = report.summary;
  const generated = formatBusinessTimestamp(now);
  const csv = renderCsv({
    title: "MiniStock inventory report",
    meta: [
      ["As of (Addis Ababa)", generated],
      [
        "Filters",
        [query.q ? `search "${query.q}"` : null, query.categoryId ? "one category" : null, query.stock !== "all" ? `stock: ${query.stock}` : null, `rows: ${query.status} products`]
          .filter(Boolean)
          .join("; "),
      ],
      ["Currency", "ETB"],
      ["Note", "Totals cover active products only. Potential sales value is not realized revenue or profit."],
    ],
    summary: [
      ["Active products", n(s.activeProducts)],
      ["Units in stock", n(s.totalUnits)],
      ["Inventory value at cost", n(s.costValue)],
      ["Potential sales value", n(s.salesValue)],
      ["Low-stock products (incl. out of stock)", n(s.lowStockProducts)],
      ["Out-of-stock products", n(s.outOfStockProducts)],
      ["Archived products (excluded)", n(s.archivedProducts)],
    ],
    table: {
      headers: ["Product", "SKU", "Category", "Quantity", "Minimum stock", "Cost price (ETB)", "Selling price (ETB)", "Inventory cost value (ETB)", "Potential sales value (ETB)", "Stock status", "Product status"],
      rows: report.rows.items.map((r) => [
        t(r.name),
        t(r.sku),
        t(r.categoryName),
        n(r.quantity),
        n(r.minStockLevel),
        n(r.costPrice),
        n(r.sellingPrice),
        n(r.costValue),
        n(r.salesValue),
        t(STATUS_LABELS[r.stockStatus]),
        t(r.isActive ? "Active" : "Archived"),
      ]),
    },
  });
  return { filename: `inventory-report_${generated.slice(0, 10)}.csv`, csv };
}
