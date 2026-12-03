import type { Prisma, StockMovementType } from "@/generated/prisma/client";
import { formatReference, PURCHASE_PREFIX, SALE_PREFIX } from "@/lib/references";
import { MAX_QUANTITY } from "@/lib/validation/common";
import type { StockAdjustmentInput } from "@/lib/validation/inventory";
import type { DbClient } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { isUniqueViolation } from "@/server/db-errors";
import { conflict, fieldError, notFound } from "@/server/http/errors";
import { type Page, pageArgs, toPage } from "@/server/pagination";

/**
 * The stock ledger.
 *
 * Invariant, for every product at all times:
 *   product.quantity = SUM(movement.quantityChange)
 *                    = quantityAfter of the movement with the highest sequence
 *
 * Every stock change (OPENING here and in products.ts, ADJUSTMENT here, PURCHASE
 * in transactions/purchases.ts, SALE in transactions/sales.ts) updates
 * Product.quantity and inserts its movement in the same transaction.
 * Movements are append-only (database trigger).
 */

export interface StockMovementDto {
  id: string;
  sequence: number;
  productId: string;
  productName: string;
  productSku: string;
  type: StockMovementType;
  quantityChange: number;
  /** Derived exactly: quantityAfter − quantityChange. */
  quantityBefore: number;
  quantityAfter: number;
  reason: string | null;
  /** The purchase/sale that caused a PURCHASE/SALE movement. */
  purchaseId: string | null;
  purchaseReference: string | null;
  saleId: string | null;
  saleReference: string | null;
  createdBy: string | null;
  createdAt: string;
}

export const movementSelect = {
  id: true,
  sequence: true,
  productId: true,
  type: true,
  quantityChange: true,
  quantityAfter: true,
  reason: true,
  purchaseId: true,
  saleId: true,
  createdAt: true,
  product: { select: { name: true, sku: true } },
  purchase: { select: { number: true } },
  sale: { select: { number: true } },
  createdBy: { select: { email: true } },
} satisfies Prisma.StockMovementSelect;

const select = movementSelect;

export function toMovementDto(row: Prisma.StockMovementGetPayload<{ select: typeof movementSelect }>): StockMovementDto {
  return {
    id: row.id,
    sequence: row.sequence,
    productId: row.productId,
    productName: row.product.name,
    productSku: row.product.sku,
    type: row.type,
    quantityChange: row.quantityChange,
    quantityBefore: row.quantityAfter - row.quantityChange,
    quantityAfter: row.quantityAfter,
    reason: row.reason,
    purchaseId: row.purchaseId,
    purchaseReference: row.purchase ? formatReference(PURCHASE_PREFIX, row.purchase.number) : null,
    saleId: row.saleId,
    saleReference: row.sale ? formatReference(SALE_PREFIX, row.sale.number) : null,
    createdBy: row.createdBy?.email ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Records the OPENING balance of a product just created in the same transaction. */
export async function recordOpeningMovement(
  tx: DbClient,
  input: { productId: string; quantity: number; actorId: string },
): Promise<void> {
  await tx.stockMovement.create({
    data: {
      productId: input.productId,
      type: "OPENING",
      quantityChange: input.quantity,
      quantityAfter: input.quantity,
      createdById: input.actorId,
    },
  });
}

export interface AdjustmentResult {
  movement: StockMovementDto;
  /** True when this request id had already been applied; nothing was changed now. */
  replayed: boolean;
}

/**
 * Applies a signed stock adjustment atomically.
 *
 * One guarded statement both validates and applies the change:
 *   UPDATE "Product" SET quantity = quantity + Δ
 *    WHERE id = ? AND "isActive" AND quantity + Δ BETWEEN 0 AND MAX
 *   RETURNING quantity
 * PostgreSQL evaluates the condition against the latest committed row under a
 * row lock, so concurrent adjustments are serialized: none can be lost and the
 * quantity can never go negative. The movement row is inserted in the same
 * transaction with the RETURNED quantity as quantityAfter.
 */
export async function adjustStock(
  productId: string,
  input: StockAdjustmentInput,
  actorId: string,
): Promise<AdjustmentResult> {
  const db = getDb();

  if (input.clientRequestId) {
    const replay = await findReplay(productId, input.clientRequestId);
    if (replay) return replay;
  }

  try {
    const movement = await db.$transaction(async (tx) => {
      const delta = input.quantityChange;
      const updated = await tx.$queryRaw<{ quantity: number }[]>`
        UPDATE "Product"
           SET "quantity" = "quantity" + ${delta}::int, "updatedAt" = now()
         WHERE "id" = ${productId}
           AND "isActive"
           AND "quantity" + ${delta}::int >= 0
           AND "quantity" + ${delta}::int <= ${MAX_QUANTITY * 2}::int
        RETURNING "quantity"`;

      const quantityAfter = updated[0]?.quantity;
      if (quantityAfter === undefined) await explainRejectedAdjustment(tx, productId, delta);

      return tx.stockMovement.create({
        data: {
          productId,
          type: "ADJUSTMENT",
          quantityChange: delta,
          quantityAfter: quantityAfter as number,
          reason: input.reason,
          createdById: actorId,
          clientRequestId: input.clientRequestId ?? null,
        },
        select,
      });
    });
    return { movement: toMovementDto(movement), replayed: false };
  } catch (error) {
    // Same request id submitted concurrently: the loser's whole transaction
    // (including its quantity update) rolled back; report the winner's result.
    if (input.clientRequestId && isUniqueViolation(error, "StockMovement_clientRequestId_key")) {
      const replay = await findReplay(productId, input.clientRequestId);
      if (replay) return replay;
    }
    throw error;
  }
}

async function findReplay(productId: string, clientRequestId: string): Promise<AdjustmentResult | null> {
  const existing = await getDb().stockMovement.findUnique({ where: { clientRequestId }, select });
  if (!existing) return null;
  if (existing.productId !== productId) {
    throw conflict("REQUEST_ID_REUSED", "This request id was already used for a different product.");
  }
  return { movement: toMovementDto(existing), replayed: true };
}

/** Called when the guarded update matched no row; always throws a specific error. */
async function explainRejectedAdjustment(tx: DbClient, productId: string, delta: number): Promise<never> {
  const product = await tx.product.findUnique({ where: { id: productId }, select: { quantity: true, isActive: true } });
  if (!product) throw notFound("Product");
  if (!product.isActive) {
    throw conflict("PRODUCT_ARCHIVED", "This product is archived. Reactivate it before adjusting stock.");
  }
  if (product.quantity + delta < 0) {
    throw fieldError(
      "INSUFFICIENT_STOCK",
      `Stock cannot go below zero: current quantity is ${product.quantity}, change is ${delta}.`,
      { quantityChange: [`At most ${product.quantity} can be removed.`] },
    );
  }
  throw fieldError("QUANTITY_TOO_LARGE", "The resulting quantity would exceed the allowed maximum.", {
    quantityChange: ["The resulting quantity is too large."],
  });
}

export async function listMovements(query: {
  productId?: string;
  type?: StockMovementType;
  page: number;
  pageSize: number;
}): Promise<Page<StockMovementDto>> {
  const where: Prisma.StockMovementWhereInput = {
    ...(query.productId ? { productId: query.productId } : {}),
    ...(query.type ? { type: query.type } : {}),
  };
  const db = getDb();
  const [rows, total] = await Promise.all([
    db.stockMovement.findMany({ where, select, orderBy: { sequence: "desc" }, ...pageArgs(query.page, query.pageSize) }),
    db.stockMovement.count({ where }),
  ]);
  return toPage(rows.map(toMovementDto), total, query.page, query.pageSize);
}

export async function getMovement(id: string): Promise<StockMovementDto> {
  const row = await getDb().stockMovement.findUnique({ where: { id }, select });
  if (!row) throw notFound("Stock movement");
  return toMovementDto(row);
}

export interface LedgerDiscrepancy {
  productId: string;
  sku: string;
  quantity: number;
  ledgerSum: number;
  lastQuantityAfter: number | null;
  openingCount: number;
}

/**
 * Reconciliation: products whose quantity disagrees with their ledger, or that
 * do not have exactly one OPENING movement. Should always return [].
 */
export async function findLedgerDiscrepancies(db: DbClient = getDb()): Promise<LedgerDiscrepancy[]> {
  return db.$queryRaw<LedgerDiscrepancy[]>`
    SELECT p."id" AS "productId", p."sku", p."quantity",
           COALESCE(SUM(m."quantityChange"), 0)::int AS "ledgerSum",
           (SELECT l."quantityAfter" FROM "StockMovement" l
             WHERE l."productId" = p."id" ORDER BY l."sequence" DESC LIMIT 1) AS "lastQuantityAfter",
           (COUNT(m."id") FILTER (WHERE m."type" = 'OPENING'))::int AS "openingCount"
      FROM "Product" p
      LEFT JOIN "StockMovement" m ON m."productId" = p."id"
     GROUP BY p."id"
    HAVING p."quantity" <> COALESCE(SUM(m."quantityChange"), 0)
        OR (COUNT(m."id") FILTER (WHERE m."type" = 'OPENING')) <> 1
        OR p."quantity" IS DISTINCT FROM (SELECT l."quantityAfter" FROM "StockMovement" l
                                           WHERE l."productId" = p."id" ORDER BY l."sequence" DESC LIMIT 1)`;
}
