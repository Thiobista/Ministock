import { getDb } from "@/server/db";
import { type ProductDto, listProducts } from "@/server/inventory/products";
import { listMovements, type StockMovementDto } from "@/server/inventory/stock";

/**
 * Inventory metrics computed by PostgreSQL in exact `numeric` arithmetic.
 * Only ACTIVE products count toward inventory figures; archived products are
 * reported separately. The value is returned as a decimal string.
 */
export interface InventoryMetrics {
  activeProducts: number;
  archivedProducts: number;
  activeCategories: number;
  activeSuppliers: number;
  lowStockProducts: number;
  outOfStockProducts: number;
  totalUnits: number;
  /** SUM(quantity × costPrice) over active products, e.g. "12345.50". */
  inventoryValue: string;
}

export async function getInventoryMetrics(): Promise<InventoryMetrics> {
  const db = getDb();
  const [productRow] = await db.$queryRaw<
    {
      activeProducts: number;
      archivedProducts: number;
      lowStockProducts: number;
      outOfStockProducts: number;
      totalUnits: string;
      inventoryValue: string;
    }[]
  >`
    SELECT
      (COUNT(*) FILTER (WHERE "isActive"))::int                                   AS "activeProducts",
      (COUNT(*) FILTER (WHERE NOT "isActive"))::int                               AS "archivedProducts",
      (COUNT(*) FILTER (WHERE "isActive" AND "quantity" <= "minStockLevel"))::int AS "lowStockProducts",
      (COUNT(*) FILTER (WHERE "isActive" AND "quantity" = 0))::int                AS "outOfStockProducts",
      COALESCE(SUM("quantity") FILTER (WHERE "isActive"), 0)::text                AS "totalUnits",
      COALESCE(SUM("quantity" * "costPrice") FILTER (WHERE "isActive"), 0)::numeric(20, 2)::text
                                                                                  AS "inventoryValue"
    FROM "Product"`;

  const [activeCategories, activeSuppliers] = await Promise.all([
    db.category.count({ where: { isActive: true } }),
    db.supplier.count({ where: { isActive: true } }),
  ]);

  return {
    activeProducts: productRow?.activeProducts ?? 0,
    archivedProducts: productRow?.archivedProducts ?? 0,
    lowStockProducts: productRow?.lowStockProducts ?? 0,
    outOfStockProducts: productRow?.outOfStockProducts ?? 0,
    totalUnits: Number(productRow?.totalUnits ?? "0"), // integer count of units (bounded), not money
    inventoryValue: productRow?.inventoryValue ?? "0.00",
    activeCategories,
    activeSuppliers,
  };
}

export async function getLowStockProducts(limit = 8): Promise<ProductDto[]> {
  const page = await listProducts({
    q: undefined,
    stock: "low",
    status: "active",
    sort: "quantity",
    page: 1,
    pageSize: limit,
  });
  return page.items;
}

export async function getRecentMovements(limit = 8): Promise<StockMovementDto[]> {
  return (await listMovements({ page: 1, pageSize: limit })).items;
}
