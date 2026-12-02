import type { Prisma } from "@/generated/prisma/client";
import { formatReference, parseReferenceNumber, PURCHASE_PREFIX } from "@/lib/references";
import type { PurchaseCreateInput, PurchaseListQuery } from "@/lib/validation/transactions";
import { getDb } from "@/server/db";
import { isUniqueViolation } from "@/server/db-errors";
import { notFound } from "@/server/http/errors";
import { lockActiveSupplier } from "@/server/inventory/locks";
import { type Page, pageArgs, toPage } from "@/server/pagination";
import {
  assertGrandTotalFits,
  assertLineTotalFits,
  dateRange,
  Decimal,
  explainRejectedLine,
  fromDateColumn,
  inLockOrder,
  MAX_STOCK_QUANTITY,
  toDateColumn,
} from "@/server/transactions/shared";

/**
 * Purchases: stock received from a supplier.
 *
 * Creating a purchase, in ONE database transaction:
 *   1. lock the supplier (if any) and require it active;
 *   2. compute every line total and the grand total with Decimal arithmetic;
 *   3. per product, in id order, one guarded statement adds the quantity and
 *      sets the current cost price to the unit cost paid:
 *        UPDATE "Product" SET quantity = quantity + q, "costPrice" = unitCost
 *         WHERE id = ? AND "isActive" AND quantity + q <= MAX RETURNING ...
 *   4. insert the purchase, its items (with name/SKU/cost snapshots) and one
 *      PURCHASE stock movement per item (quantityAfter = returned quantity).
 * Any failure rolls everything back. The database additionally refuses to
 * COMMIT a purchase whose items, totals and movements do not match.
 *
 * Purchases are inventory acquisitions, not expenses: they never reduce profit.
 */

export interface PurchaseItemDto {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  quantity: number;
  /** Decimal strings, as recorded at purchase time. */
  unitCost: string;
  lineTotal: string;
}

export interface PurchaseSummaryDto {
  id: string;
  number: number;
  reference: string;
  supplierId: string | null;
  supplierName: string | null;
  /** Business date "YYYY-MM-DD". */
  purchaseDate: string;
  itemCount: number;
  totalAmount: string;
  createdAt: string;
}

export interface PurchaseDetailDto extends PurchaseSummaryDto {
  notes: string | null;
  createdBy: string | null;
  items: PurchaseItemDto[];
}

export interface PurchaseResult {
  purchase: PurchaseDetailDto;
  /** True when this clientRequestId had already been recorded; nothing new was stored. */
  replayed: boolean;
}

const summarySelect = {
  id: true,
  number: true,
  supplierId: true,
  purchaseDate: true,
  itemCount: true,
  totalAmount: true,
  createdAt: true,
  supplier: { select: { name: true } },
} satisfies Prisma.PurchaseSelect;

const detailSelect = {
  ...summarySelect,
  notes: true,
  createdBy: { select: { email: true } },
  items: {
    select: { id: true, productId: true, productName: true, productSku: true, quantity: true, unitCost: true, lineTotal: true },
    orderBy: [{ productName: "asc" }, { productSku: "asc" }],
  },
} satisfies Prisma.PurchaseSelect;

function toSummary(row: Prisma.PurchaseGetPayload<{ select: typeof summarySelect }>): PurchaseSummaryDto {
  return {
    id: row.id,
    number: row.number,
    reference: formatReference(PURCHASE_PREFIX, row.number),
    supplierId: row.supplierId,
    supplierName: row.supplier?.name ?? null,
    purchaseDate: fromDateColumn(row.purchaseDate),
    itemCount: row.itemCount,
    totalAmount: row.totalAmount.toFixed(2),
    createdAt: row.createdAt.toISOString(),
  };
}

function toDetail(row: Prisma.PurchaseGetPayload<{ select: typeof detailSelect }>): PurchaseDetailDto {
  return {
    ...toSummary(row),
    notes: row.notes,
    createdBy: row.createdBy?.email ?? null,
    items: row.items.map((item) => ({
      ...item,
      unitCost: item.unitCost.toFixed(2),
      lineTotal: item.lineTotal.toFixed(2),
    })),
  };
}

export async function createPurchase(input: PurchaseCreateInput, actorId: string): Promise<PurchaseResult> {
  const replay = await findByRequestId(input.clientRequestId);
  if (replay) return { purchase: replay, replayed: true };

  const lines = inLockOrder(input.items).map((line) => {
    const lineTotal = new Decimal(line.unitCost).mul(line.quantity);
    assertLineTotalFits(lineTotal, line.index);
    return { ...line, lineTotal };
  });
  const totalAmount = lines.reduce((sum, line) => sum.add(line.lineTotal), new Decimal(0));
  assertGrandTotalFits(totalAmount);

  try {
    const id = await getDb().$transaction(async (tx) => {
      if (input.supplierId) await lockActiveSupplier(tx, input.supplierId);

      const applied = [];
      for (const line of lines) {
        const rows = await tx.$queryRaw<{ quantity: number; name: string; sku: string }[]>`
          UPDATE "Product"
             SET "quantity" = "quantity" + ${line.quantity}::int,
                 "costPrice" = ${line.unitCost}::numeric,
                 "updatedAt" = now()
           WHERE "id" = ${line.productId}
             AND "isActive"
             AND "quantity"::bigint + ${line.quantity}::bigint <= ${MAX_STOCK_QUANTITY}::bigint
          RETURNING "quantity", "name", "sku"`;
        const product = rows[0];
        if (!product) await explainRejectedLine(tx, line, "purchase");
        applied.push({ line, product: product as NonNullable<typeof product> });
      }

      const purchase = await tx.purchase.create({
        data: {
          supplierId: input.supplierId,
          purchaseDate: toDateColumn(input.purchaseDate),
          notes: input.notes ?? null,
          totalAmount,
          itemCount: lines.length,
          createdById: actorId,
          clientRequestId: input.clientRequestId,
        },
        select: { id: true },
      });

      await tx.purchaseItem.createMany({
        data: applied.map(({ line, product }) => ({
          purchaseId: purchase.id,
          productId: line.productId,
          productName: product.name,
          productSku: product.sku,
          quantity: line.quantity,
          unitCost: line.unitCost,
          lineTotal: line.lineTotal,
        })),
      });

      // Inserted while every product row is still locked, so each movement's
      // sequence follows the real order of stock changes for its product.
      await tx.stockMovement.createMany({
        data: applied.map(({ line, product }) => ({
          productId: line.productId,
          type: "PURCHASE" as const,
          quantityChange: line.quantity,
          quantityAfter: product.quantity,
          purchaseId: purchase.id,
          createdById: actorId,
        })),
      });

      return purchase.id;
    });
    return { purchase: await getPurchase(id), replayed: false };
  } catch (error) {
    // The same request submitted concurrently: the loser's whole transaction
    // (including its stock changes) rolled back; report the winner's purchase.
    if (isUniqueViolation(error, "Purchase_clientRequestId_key")) {
      const winner = await findByRequestId(input.clientRequestId);
      if (winner) return { purchase: winner, replayed: true };
    }
    throw error;
  }
}

async function findByRequestId(clientRequestId: string): Promise<PurchaseDetailDto | null> {
  const row = await getDb().purchase.findUnique({ where: { clientRequestId }, select: detailSelect });
  return row ? toDetail(row) : null;
}

export async function getPurchase(id: string): Promise<PurchaseDetailDto> {
  const row = await getDb().purchase.findUnique({ where: { id }, select: detailSelect });
  if (!row) throw notFound("Purchase");
  return toDetail(row);
}

const ORDER_BY: Record<PurchaseListQuery["sort"], Prisma.PurchaseOrderByWithRelationInput[]> = {
  newest: [{ purchaseDate: "desc" }, { number: "desc" }],
  oldest: [{ purchaseDate: "asc" }, { number: "asc" }],
  total: [{ totalAmount: "desc" }, { number: "desc" }],
};

export async function listPurchases(query: PurchaseListQuery): Promise<Page<PurchaseSummaryDto>> {
  const purchaseDate = dateRange(query.from, query.to);
  const where: Prisma.PurchaseWhereInput = {
    // A search term that cannot be a purchase reference matches nothing.
    ...(query.q ? { number: parseReferenceNumber(PURCHASE_PREFIX, query.q) ?? -1 } : {}),
    ...(purchaseDate ? { purchaseDate } : {}),
    ...(query.supplierId ? { supplierId: query.supplierId } : {}),
  };
  const db = getDb();
  const [rows, total] = await Promise.all([
    db.purchase.findMany({ where, select: summarySelect, orderBy: ORDER_BY[query.sort], ...pageArgs(query.page, query.pageSize) }),
    db.purchase.count({ where }),
  ]);
  return toPage(rows.map(toSummary), total, query.page, query.pageSize);
}
