import type { Prisma } from "@/generated/prisma/client";
import type { ProductCreateInput, ProductListQuery, ProductUpdateInput } from "@/lib/validation/inventory";
import { getDb } from "@/server/db";
import { isUniqueViolation } from "@/server/db-errors";
import { conflict } from "@/server/http/errors";
import { assertProductActive, lockActiveCategory, lockProduct } from "@/server/inventory/locks";
import { recordOpeningMovement } from "@/server/inventory/stock";
import { type Page, pageArgs, toPage } from "@/server/pagination";

export type StockStatus = "in" | "low" | "out";

export interface ProductDto {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  categoryId: string;
  categoryName: string;
  categoryIsActive: boolean;
  /** Exact decimal strings, e.g. "25.00". */
  costPrice: string;
  sellingPrice: string;
  quantity: number;
  minStockLevel: number;
  stockStatus: StockStatus;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Low stock: quantity <= minimum stock level. Out of stock: quantity = 0. */
export function stockStatusOf(quantity: number, minStockLevel: number): StockStatus {
  if (quantity === 0) return "out";
  return quantity <= minStockLevel ? "low" : "in";
}

const SKU_INDEX = "Product_sku_key";
const duplicateSku = () =>
  conflict("SKU_TAKEN", "Another product already uses this SKU.", {
    sku: ["This SKU is already in use (SKUs are not case-sensitive)."],
  });

const select = {
  id: true,
  name: true,
  sku: true,
  description: true,
  categoryId: true,
  costPrice: true,
  sellingPrice: true,
  quantity: true,
  minStockLevel: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { name: true, isActive: true } },
} satisfies Prisma.ProductSelect;

function toDto(row: Prisma.ProductGetPayload<{ select: typeof select }>): ProductDto {
  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    description: row.description,
    categoryId: row.categoryId,
    categoryName: row.category.name,
    categoryIsActive: row.category.isActive,
    costPrice: row.costPrice.toFixed(2),
    sellingPrice: row.sellingPrice.toFixed(2),
    quantity: row.quantity,
    minStockLevel: row.minStockLevel,
    stockStatus: stockStatusOf(row.quantity, row.minStockLevel),
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const ORDER_BY: Record<ProductListQuery["sort"], Prisma.ProductOrderByWithRelationInput[]> = {
  name: [{ name: "asc" }, { sku: "asc" }],
  sku: [{ sku: "asc" }],
  quantity: [{ quantity: "asc" }, { name: "asc" }],
  updated: [{ updatedAt: "desc" }],
};

export async function listProducts(query: ProductListQuery): Promise<Page<ProductDto>> {
  const db = getDb();
  const minStock = db.product.fields.minStockLevel;
  const stockWhere: Record<ProductListQuery["stock"], Prisma.ProductWhereInput> = {
    all: {},
    low: { quantity: { lte: minStock } },
    out: { quantity: 0 },
    in: { quantity: { gt: minStock } },
  };

  const where: Prisma.ProductWhereInput = {
    ...(query.status === "all" ? {} : { isActive: query.status === "active" }),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...stockWhere[query.stock],
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { sku: { contains: query.q.toUpperCase() } },
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    db.product.findMany({ where, select, orderBy: ORDER_BY[query.sort], ...pageArgs(query.page, query.pageSize) }),
    db.product.count({ where }),
  ]);
  return toPage(rows.map(toDto), total, query.page, query.pageSize);
}

export async function getProduct(id: string): Promise<ProductDto | null> {
  const row = await getDb().product.findUnique({ where: { id }, select });
  return row ? toDto(row) : null;
}

/**
 * Creates the product and its OPENING stock movement in one transaction:
 * both are stored or neither is. A zero opening quantity still gets an
 * OPENING movement (change 0, after 0), so every product has a complete ledger.
 */
export async function createProduct(input: ProductCreateInput, actorId: string): Promise<ProductDto> {
  try {
    return await getDb().$transaction(async (tx) => {
      await lockActiveCategory(tx, input.categoryId);
      const product = await tx.product.create({
        data: {
          name: input.name,
          sku: input.sku,
          description: input.description ?? null,
          categoryId: input.categoryId,
          costPrice: input.costPrice,
          sellingPrice: input.sellingPrice,
          minStockLevel: input.minStockLevel,
          quantity: input.openingQuantity,
        },
        select,
      });
      await recordOpeningMovement(tx, { productId: product.id, quantity: input.openingQuantity, actorId });
      return toDto(product);
    });
  } catch (error) {
    if (isUniqueViolation(error, SKU_INDEX)) throw duplicateSku();
    throw error;
  }
}

/**
 * Updates descriptive fields and prices. Quantity is deliberately not
 * updatable here (the input schema rejects it): stock changes go through the
 * ledger. Price changes never alter recorded movements; future sale/purchase
 * items keep their own price snapshots.
 */
export async function updateProduct(id: string, input: ProductUpdateInput): Promise<ProductDto> {
  try {
    return await getDb().$transaction(async (tx) => {
      const current = await lockProduct(tx, id);
      assertProductActive(current);
      if (input.categoryId !== undefined && input.categoryId !== current.categoryId) {
        await lockActiveCategory(tx, input.categoryId);
      }
      const row = await tx.product.update({
        where: { id },
        data: {
          name: input.name,
          sku: input.sku,
          description: input.description,
          categoryId: input.categoryId,
          costPrice: input.costPrice,
          sellingPrice: input.sellingPrice,
          minStockLevel: input.minStockLevel,
        },
        select,
      });
      return toDto(row);
    });
  } catch (error) {
    if (isUniqueViolation(error, SKU_INDEX)) throw duplicateSku();
    throw error;
  }
}

/** Archive (isActive = false) or reactivate. Reactivation requires an active category. */
export async function setProductActive(id: string, isActive: boolean): Promise<ProductDto> {
  return getDb().$transaction(async (tx) => {
    const current = await lockProduct(tx, id);
    if (isActive && !current.isActive) await lockActiveCategory(tx, current.categoryId);
    const row = await tx.product.update({ where: { id }, data: { isActive }, select });
    return toDto(row);
  });
}

/** Active products for the purchase/sale forms. Display only: the server re-reads everything. */
export interface ProductOption {
  id: string;
  name: string;
  sku: string;
  quantity: number;
  costPrice: string;
  sellingPrice: string;
}

export async function listActiveProductOptions(limit = 1000): Promise<ProductOption[]> {
  const rows = await getDb().product.findMany({
    where: { isActive: true },
    select: { id: true, name: true, sku: true, quantity: true, costPrice: true, sellingPrice: true },
    orderBy: [{ name: "asc" }, { sku: "asc" }],
    take: limit,
  });
  return rows.map((row) => ({ ...row, costPrice: row.costPrice.toFixed(2), sellingPrice: row.sellingPrice.toFixed(2) }));
}
