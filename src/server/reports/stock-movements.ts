import type { Prisma, StockMovementType } from "@/generated/prisma/client";
import { n, renderCsv, t } from "@/lib/csv";
import { addDaysIso, businessDayStart, formatBusinessTimestamp } from "@/lib/dates";
import { periodSlug, type ResolvedPeriod } from "@/lib/report-periods";
import type { StockMovementReportQuery } from "@/lib/validation/reports";
import { movementSelect, type StockMovementDto, toMovementDto } from "@/server/inventory/stock";
import { periodOf, readSnapshot, type ReportOptions, type ReportRows, rowsPage, rowWindow } from "@/server/reports/shared";

/**
 * Stock movement report, read straight from the append-only StockMovement
 * ledger (the source of truth for every quantity). Nothing is derived from
 * current product quantities and nothing is written.
 *
 * Dates filter on when the movement was recorded (createdAt), using
 * Addis Ababa business-day boundaries: a day runs 00:00–24:00 local time
 * (21:00–21:00 UTC). A backdated purchase or sale therefore appears on the
 * day it was entered, which is when the stock actually changed in the ledger.
 */

export const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  OPENING: "Opening stock",
  ADJUSTMENT: "Adjustment",
  PURCHASE: "Purchase",
  SALE: "Sale",
};

export interface StockMovementReportSummary {
  movementCount: number;
  unitsIn: number;
  unitsOut: number;
  netChange: number;
  byType: { type: StockMovementType; label: string; count: number; netChange: number }[];
}

export interface StockMovementReport {
  range: ResolvedPeriod;
  summary: StockMovementReportSummary;
  rows: ReportRows<StockMovementDto>;
}

function movementWhere(query: StockMovementReportQuery, range: ResolvedPeriod): Prisma.StockMovementWhereInput {
  const createdAt: Prisma.DateTimeFilter = {};
  if (range.from) createdAt.gte = businessDayStart(range.from);
  if (range.to) createdAt.lt = businessDayStart(addDaysIso(range.to, 1));
  return {
    ...(range.from || range.to ? { createdAt } : {}),
    ...(query.productId ? { productId: query.productId } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.q
      ? {
          product: {
            OR: [{ name: { contains: query.q, mode: "insensitive" } }, { sku: { contains: query.q.toUpperCase() } }],
          },
        }
      : {}),
  };
}

export async function getStockMovementReport(query: StockMovementReportQuery, options: ReportOptions = {}): Promise<StockMovementReport> {
  const mode = options.mode ?? "page";
  const range = periodOf(query, options.now);
  const where = movementWhere(query, range);

  return readSnapshot(async (tx) => {
    const [byType, unitsIn, unitsOut] = await Promise.all([
      tx.stockMovement.groupBy({ by: ["type"], where, _count: { _all: true }, _sum: { quantityChange: true } }),
      tx.stockMovement.aggregate({ where: { AND: [where, { quantityChange: { gt: 0 } }] }, _sum: { quantityChange: true } }),
      tx.stockMovement.aggregate({ where: { AND: [where, { quantityChange: { lt: 0 } }] }, _sum: { quantityChange: true } }),
    ]);
    const movementCount = byType.reduce((sum, g) => sum + g._count._all, 0);
    const window = rowWindow(mode, query.page, query.pageSize, movementCount);
    const rows = await tx.stockMovement.findMany({
      where,
      select: movementSelect,
      orderBy: { sequence: query.sort === "oldest" ? "asc" : "desc" },
      take: window.take,
      skip: window.skip,
    });
    const inUnits = unitsIn._sum.quantityChange ?? 0;
    const outUnits = -(unitsOut._sum.quantityChange ?? 0);

    return {
      range,
      summary: {
        movementCount,
        unitsIn: inUnits,
        unitsOut: outUnits,
        netChange: inUnits - outUnits,
        byType: (Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[]).flatMap((type) => {
          const g = byType.find((x) => x.type === type);
          return g ? [{ type, label: MOVEMENT_TYPE_LABELS[type], count: g._count._all, netChange: g._sum.quantityChange ?? 0 }] : [];
        }),
      },
      rows: rowsPage(rows.map(toMovementDto), movementCount, query, mode),
    };
  });
}

export function movementReference(m: StockMovementDto): string {
  return m.purchaseReference ?? m.saleReference ?? "";
}

export async function exportStockMovementReport(
  query: StockMovementReportQuery,
  options: ReportOptions = {},
): Promise<{ filename: string; csv: string }> {
  const report = await getStockMovementReport(query, { ...options, mode: "export" });
  const s = report.summary;
  const csv = renderCsv({
    title: "MiniStock stock movement report",
    meta: [
      ["Period (date recorded)", report.range.label],
      [
        "Filters",
        [query.q ? `product "${query.q}"` : null, query.productId ? "one product" : null, query.type ? `type ${MOVEMENT_TYPE_LABELS[query.type]}` : null]
          .filter(Boolean)
          .join("; ") || "none",
      ],
      ["Generated (Addis Ababa)", formatBusinessTimestamp(options.now ?? new Date())],
    ],
    summary: [
      ["Movements", n(s.movementCount)],
      ["Units in", n(s.unitsIn)],
      ["Units out", n(s.unitsOut)],
      ["Net change", n(s.netChange)],
    ],
    sections: [
      { title: "By movement type", headers: ["Type", "Movements", "Net change"], rows: s.byType.map((x) => [t(x.label), n(x.count), n(x.netChange)]) },
    ],
    table: {
      headers: ["Recorded (Addis Ababa)", "Product", "SKU", "Type", "Reference", "Quantity before", "Quantity change", "Quantity after", "Reason", "By"],
      rows: report.rows.items.map((m) => [
        t(formatBusinessTimestamp(new Date(m.createdAt))),
        t(m.productName),
        t(m.productSku),
        t(MOVEMENT_TYPE_LABELS[m.type]),
        t(movementReference(m)),
        n(m.quantityBefore),
        n(m.quantityChange),
        n(m.quantityAfter),
        t(m.reason ?? (m.type === "OPENING" ? "Opening balance" : "")),
        t(m.createdBy ?? ""),
      ]),
    },
  });
  return { filename: `stock-movements_${periodSlug(report.range)}.csv`, csv };
}
