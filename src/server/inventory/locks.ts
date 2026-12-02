import type { DbClient } from "@/server/auth/session";
import { conflict, fieldError, notFound } from "@/server/http/errors";

/**
 * Row locks used inside transactions so that checks and writes cannot race:
 *
 * - A product write takes FOR SHARE on its category and requires it active.
 *   Deactivating a category updates the category row (exclusive lock) and then
 *   counts active products. Whichever transaction locks first wins; the other
 *   sees the committed result. An active product can therefore never end up in
 *   an inactive category.
 * - Product edits/status changes take FOR UPDATE on the product row, which
 *   also serializes them with stock adjustments (which update the same row).
 */

export async function lockActiveCategory(tx: DbClient, categoryId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ isActive: boolean }[]>`
    SELECT "isActive" FROM "Category" WHERE "id" = ${categoryId} FOR SHARE`;
  const row = rows[0];
  if (!row) throw fieldError("CATEGORY_NOT_FOUND", "The selected category does not exist.", { categoryId: ["Select an existing category."] });
  if (!row.isActive) {
    throw fieldError("CATEGORY_INACTIVE", "The selected category is inactive.", {
      categoryId: ["This category is inactive. Choose an active category or reactivate it first."],
    });
  }
}

export interface LockedProduct {
  isActive: boolean;
  categoryId: string;
  quantity: number;
}

export async function lockProduct(tx: DbClient, productId: string): Promise<LockedProduct> {
  const rows = await tx.$queryRaw<LockedProduct[]>`
    SELECT "isActive", "categoryId", "quantity" FROM "Product" WHERE "id" = ${productId} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw notFound("Product");
  return row;
}

export function assertProductActive(product: LockedProduct): void {
  if (!product.isActive) {
    throw conflict("PRODUCT_ARCHIVED", "This product is archived. Reactivate it before making changes.");
  }
}

/**
 * A purchase takes FOR SHARE on its supplier and requires it active.
 * Archiving a supplier updates the row (exclusive lock), so a purchase can
 * never be recorded against a supplier archived in the same instant.
 */
export async function lockActiveSupplier(tx: DbClient, supplierId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ isActive: boolean }[]>`
    SELECT "isActive" FROM "Supplier" WHERE "id" = ${supplierId} FOR SHARE`;
  const row = rows[0];
  if (!row) {
    throw fieldError("SUPPLIER_NOT_FOUND", "The selected supplier does not exist.", { supplierId: ["Select an existing supplier."] });
  }
  if (!row.isActive) {
    throw fieldError("SUPPLIER_INACTIVE", "The selected supplier is archived.", {
      supplierId: ["This supplier is archived. Choose an active supplier or reactivate it first."],
    });
  }
}
