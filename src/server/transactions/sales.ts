import type { Prisma } from "@/generated/prisma/client";
import { formatReference, parseReferenceNumber, SALE_PREFIX } from "@/lib/references";
import type { SaleCreateInput, SaleListQuery } from "@/lib/validation/transactions";
import { getDb } from "@/server/db";
import { isUniqueViolation } from "@/server/db-errors";
import { notFound } from "@/server/http/errors";
import { type Page, pageArgs, toPage } from "@/server/pagination";
import {
  assertGrandTotalFits,
  assertLineTotalFits,
  dateRange,
  Decimal,
  explainRejectedLine,
  fromDateColumn,
  inLockOrder,
  toDateColumn,
} from "@/server/transactions/shared";

/**
 * Sales: stock sold to customers.
 *
 * Creating a sale, in ONE database transaction:
 *   1. per product, in id order, one guarded statement removes the quantity
 *      and returns the product's CURRENT selling and cost price, read under
 *      the same row lock:
 *        UPDATE "Product" SET quantity = quantity - q
 *         WHERE id = ? AND "isActive" AND quantity >= q
 *        RETURNING quantity, name, sku, "sellingPrice", "costPrice"
 *      No row → the whole sale is rejected (e.g. INSUFFICIENT_STOCK). PostgreSQL
 *      re-evaluates the condition against the latest committed row, so
 *      concurrent sales can never oversell;
 *   2. compute revenue (Σ quantity × unit price) and COGS (Σ quantity × unit
 *      cost) with Decimal arithmetic;
 *   3. insert the sale, its items (name/SKU/price/cost snapshots) and one SALE
 *      stock movement per item.
 * Any failure rolls everything back; the database also refuses to COMMIT a
 * sale whose items, totals and movements do not match.
 *
 * Prices are never taken from the client: the selling price is the product's
 * current selling price (there is no price override in this application).
 */

export interface SaleItemDto {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  quantity: number;
  /** Decimal strings, as recorded at sale time. */
  unitPrice: string;
  unitCost: string;
  lineTotal: string;
  costTotal: string;
  grossProfit: string;
}

export interface SaleSummaryDto {
  id: string;
  number: number;
  reference: string;
  /** Business date "YYYY-MM-DD". */
  saleDate: string;
  itemCount: number;
  /** Revenue. */
  totalAmount: string;
  /** Cost of goods sold. */
  totalCost: string;
  grossProfit: string;
  createdAt: string;
}

export interface SaleDetailDto extends SaleSummaryDto {
  notes: string | null;
  createdBy: string | null;
  items: SaleItemDto[];
}

export interface SaleResult {
  sale: SaleDetailDto;
  /** True when this clientRequestId had already been recorded; nothing new was stored. */
  replayed: boolean;
}

const summarySelect = {
  id: true,
  number: true,
  saleDate: true,
  itemCount: true,
  totalAmount: true,
  totalCost: true,
  createdAt: true,
} satisfies Prisma.SaleSelect;

const detailSelect = {
  ...summarySelect,
  notes: true,
  createdBy: { select: { email: true } },
  items: {
    select: {
      id: true,
      productId: true,
      productName: true,
      productSku: true,
      quantity: true,
      unitPrice: true,
      unitCost: true,
      lineTotal: true,
      costTotal: true,
    },
    orderBy: [{ productName: "asc" }, { productSku: "asc" }],
  },
} satisfies Prisma.SaleSelect;

function toSummary(row: Prisma.SaleGetPayload<{ select: typeof summarySelect }>): SaleSummaryDto {
  return {
    id: row.id,
    number: row.number,
    reference: formatReference(SALE_PREFIX, row.number),
    saleDate: fromDateColumn(row.saleDate),
    itemCount: row.itemCount,
    totalAmount: row.totalAmount.toFixed(2),
    totalCost: row.totalCost.toFixed(2),
    grossProfit: row.totalAmount.sub(row.totalCost).toFixed(2),
    createdAt: row.createdAt.toISOString(),
  };
}

function toDetail(row: Prisma.SaleGetPayload<{ select: typeof detailSelect }>): SaleDetailDto {
  return {
    ...toSummary(row),
    notes: row.notes,
    createdBy: row.createdBy?.email ?? null,
    items: row.items.map((item) => ({
      ...item,
      unitPrice: item.unitPrice.toFixed(2),
      unitCost: item.unitCost.toFixed(2),
      lineTotal: item.lineTotal.toFixed(2),
      costTotal: item.costTotal.toFixed(2),
      grossProfit: item.lineTotal.sub(item.costTotal).toFixed(2),
    })),
  };
}

interface LockedSaleProduct {
  quantity: number;
  name: string;
  sku: string;
  sellingPrice: string;
  costPrice: string;
}

export async function createSale(input: SaleCreateInput, actorId: string): Promise<SaleResult> {
  const replay = await findByRequestId(input.clientRequestId);
  if (replay) return { sale: replay, replayed: true };

  try {
    const id = await getDb().$transaction(async (tx) => {
      const applied = [];
      for (const line of inLockOrder(input.items)) {
        const rows = await tx.$queryRaw<LockedSaleProduct[]>`
          UPDATE "Product"
             SET "quantity" = "quantity" - ${line.quantity}::int,
                 "updatedAt" = now()
           WHERE "id" = ${line.productId}
             AND "isActive"
             AND "quantity" >= ${line.quantity}::int
          RETURNING "quantity", "name", "sku", "sellingPrice"::text AS "sellingPrice", "costPrice"::text AS "costPrice"`;
        const product = rows[0];
        if (!product) await explainRejectedLine(tx, line, "sale");
        const locked = product as LockedSaleProduct;
        const unitPrice = new Decimal(locked.sellingPrice);
        const unitCost = new Decimal(locked.costPrice);
        const lineTotal = unitPrice.mul(line.quantity);
        const costTotal = unitCost.mul(line.quantity);
        assertLineTotalFits(lineTotal, line.index);
        assertLineTotalFits(costTotal, line.index);
        applied.push({ line, product: locked, unitPrice, unitCost, lineTotal, costTotal });
      }

      const totalAmount = applied.reduce((sum, a) => sum.add(a.lineTotal), new Decimal(0));
      const totalCost = applied.reduce((sum, a) => sum.add(a.costTotal), new Decimal(0));
      assertGrandTotalFits(totalAmount);
      assertGrandTotalFits(totalCost);

      const sale = await tx.sale.create({
        data: {
          saleDate: toDateColumn(input.saleDate),
          notes: input.notes ?? null,
          totalAmount,
          totalCost,
          itemCount: applied.length,
          createdById: actorId,
          clientRequestId: input.clientRequestId,
        },
        select: { id: true },
      });

      await tx.saleItem.createMany({
        data: applied.map((a) => ({
          saleId: sale.id,
          productId: a.line.productId,
          productName: a.product.name,
          productSku: a.product.sku,
          quantity: a.line.quantity,
          unitPrice: a.unitPrice,
          unitCost: a.unitCost,
          lineTotal: a.lineTotal,
          costTotal: a.costTotal,
        })),
      });

      // Inserted while every product row is still locked (see purchases.ts).
      await tx.stockMovement.createMany({
        data: applied.map((a) => ({
          productId: a.line.productId,
          type: "SALE" as const,
          quantityChange: -a.line.quantity,
          quantityAfter: a.product.quantity,
          saleId: sale.id,
          createdById: actorId,
        })),
      });

      return sale.id;
    });
    return { sale: await getSale(id), replayed: false };
  } catch (error) {
    if (isUniqueViolation(error, "Sale_clientRequestId_key")) {
      const winner = await findByRequestId(input.clientRequestId);
      if (winner) return { sale: winner, replayed: true };
    }
    throw error;
  }
}

async function findByRequestId(clientRequestId: string): Promise<SaleDetailDto | null> {
  const row = await getDb().sale.findUnique({ where: { clientRequestId }, select: detailSelect });
  return row ? toDetail(row) : null;
}

export async function getSale(id: string): Promise<SaleDetailDto> {
  const row = await getDb().sale.findUnique({ where: { id }, select: detailSelect });
  if (!row) throw notFound("Sale");
  return toDetail(row);
}

const ORDER_BY: Record<SaleListQuery["sort"], Prisma.SaleOrderByWithRelationInput[]> = {
  newest: [{ saleDate: "desc" }, { number: "desc" }],
  oldest: [{ saleDate: "asc" }, { number: "asc" }],
  total: [{ totalAmount: "desc" }, { number: "desc" }],
};

export async function listSales(query: SaleListQuery): Promise<Page<SaleSummaryDto>> {
  const saleDate = dateRange(query.from, query.to);
  const where: Prisma.SaleWhereInput = {
    ...(query.q ? { number: parseReferenceNumber(SALE_PREFIX, query.q) ?? -1 } : {}),
    ...(saleDate ? { saleDate } : {}),
  };
  const db = getDb();
  const [rows, total] = await Promise.all([
    db.sale.findMany({ where, select: summarySelect, orderBy: ORDER_BY[query.sort], ...pageArgs(query.page, query.pageSize) }),
    db.sale.count({ where }),
  ]);
  return toPage(rows.map(toSummary), total, query.page, query.pageSize);
}
