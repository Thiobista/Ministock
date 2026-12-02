import { Prisma } from "@/generated/prisma/client";
import { formatAmount } from "@/lib/money";
import { MAX_QUANTITY } from "@/lib/validation/common";
import type { DbClient } from "@/server/auth/session";
import { fieldError } from "@/server/http/errors";

/**
 * Helpers shared by the purchase and sales services.
 *
 * Locking order: every multi-product transaction changes products in
 * ascending id order. Two purchases/sales touching the same products
 * therefore always lock rows in the same order and cannot deadlock; single-
 * product writers (adjustments, product edits) cannot form a cycle with them.
 */

export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;

/** Upper bound of a stored product quantity (same bound as stock adjustments). */
export const MAX_STOCK_QUANTITY = MAX_QUANTITY * 2;

/** Largest value of a Decimal(15,2) total column. */
export const MAX_TOTAL = new Decimal("9999999999999.99");

/** Field key used in error details for one line: "items.2.quantity". */
export function itemField(index: number, field: "productId" | "quantity" | "unitCost"): string {
  return `items.${index}.${field}`;
}

/** Lines tagged with their position in the request, sorted by product id for locking. */
export function inLockOrder<T extends { productId: string }>(items: T[]): (T & { index: number })[] {
  return items
    .map((item, index) => ({ ...item, index }))
    .sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
}

export function assertLineTotalFits(total: Decimal, index: number): void {
  if (total.greaterThan(MAX_TOTAL)) {
    throw fieldError("AMOUNT_TOO_LARGE", "A line total is larger than the system can record.", {
      [itemField(index, "quantity")]: [`The line total may be at most ${formatAmount(MAX_TOTAL.toFixed(2))}.`],
    });
  }
}

export function assertGrandTotalFits(total: Decimal): void {
  if (total.greaterThan(MAX_TOTAL)) {
    throw fieldError("AMOUNT_TOO_LARGE", "The transaction total is larger than the system can record.", {
      items: [`The total may be at most ${formatAmount(MAX_TOTAL.toFixed(2))}.`],
    });
  }
}

/** "2026-12-02" → Date for a PostgreSQL DATE column (UTC midnight, no zone shift). */
export function toDateColumn(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

/** Date read from a DATE column → "2026-12-02". */
export function fromDateColumn(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Inclusive business-date range filter. */
export function dateRange(from?: string, to?: string): { gte?: Date; lte?: Date } | undefined {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: toDateColumn(from) } : {}), ...(to ? { lte: toDateColumn(to) } : {}) };
}

/**
 * Called when a guarded product UPDATE matched no row; always throws an error
 * that names the offending line. The read happens after the failed update, so
 * it reports the latest committed state.
 */
export async function explainRejectedLine(
  tx: DbClient,
  line: { productId: string; quantity: number; index: number },
  kind: "purchase" | "sale",
): Promise<never> {
  const product = await tx.product.findUnique({
    where: { id: line.productId },
    select: { name: true, quantity: true, isActive: true },
  });
  if (!product) {
    throw fieldError("PRODUCT_NOT_FOUND", "A selected product does not exist.", {
      [itemField(line.index, "productId")]: ["Select an existing product."],
    });
  }
  if (!product.isActive) {
    throw fieldError("PRODUCT_ARCHIVED", `${product.name} is archived and cannot be ${kind === "sale" ? "sold" : "purchased"}.`, {
      [itemField(line.index, "productId")]: ["This product is archived. Reactivate it or choose another product."],
    });
  }
  if (kind === "sale" && product.quantity < line.quantity) {
    const available = product.quantity.toLocaleString("en-US");
    throw fieldError(
      "INSUFFICIENT_STOCK",
      `Not enough stock for ${product.name}: ${available} available, ${line.quantity.toLocaleString("en-US")} requested.`,
      { [itemField(line.index, "quantity")]: [product.quantity === 0 ? "This product is out of stock." : `Only ${available} in stock.`] },
    );
  }
  throw fieldError("QUANTITY_TOO_LARGE", `The resulting stock of ${product.name} would exceed the allowed maximum.`, {
    [itemField(line.index, "quantity")]: ["The resulting stock quantity is too large."],
  });
}
