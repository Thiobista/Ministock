import { beforeEach, describe, expect, it } from "vitest";
import * as dashboard from "@/app/api/dashboard/inventory/route";
import { getDb } from "@/server/db";
import type { InventoryMetrics } from "@/server/inventory/dashboard";
import { createProduct, setProductActive } from "@/server/inventory/products";
import { adjustStock } from "@/server/inventory/stock";
import { createAdmin, resetDatabase, signInAsAdmin } from "./helpers";
import { type Envelope, type Handler, makeApi } from "./inventory-api";

let cookie = "";
const api = makeApi(() => cookie);
let adminId = "";
let categoryId = "";

beforeEach(async () => {
  await resetDatabase();
  adminId = (await createAdmin()).id;
  cookie = await signInAsAdmin();
  categoryId = (await getDb().category.create({ data: { name: "General" } })).id;
});

async function product(sku: string, costPrice: string, openingQuantity: number, minStockLevel: number) {
  return createProduct(
    { name: sku, sku, description: null, categoryId, costPrice, sellingPrice: "100.00", minStockLevel, openingQuantity },
    adminId,
  );
}

async function metrics(): Promise<InventoryMetrics> {
  const res = await api<Envelope<{ metrics: InventoryMetrics }>>(dashboard.GET as Handler, "/api/dashboard/inventory");
  expect(res.status).toBe(200);
  return res.body.data.metrics;
}

describe("inventory dashboard metrics", () => {
  it("is all zeros on an empty database", async () => {
    expect(await metrics()).toEqual({
      activeProducts: 0,
      archivedProducts: 0,
      activeCategories: 1,
      activeSuppliers: 0,
      lowStockProducts: 0,
      outOfStockProducts: 0,
      totalUnits: 0,
      inventoryValue: "0.00",
    });
  });

  it("computes counts, low stock (≤ minimum) and exact decimal inventory value", async () => {
    await product("A", "0.10", 3, 1); // 0.30 (0.1 × 3 is not exact in binary floating point)
    await product("B", "19.99", 3, 3); // 59.97, low (quantity = minimum)
    await product("C", "1234567.89", 7, 0); // 8641975.23
    await product("D", "5.00", 0, 2); // 0, low and out of stock
    await getDb().supplier.create({ data: { name: "Acme" } });

    expect(await metrics()).toMatchObject({
      activeProducts: 4,
      archivedProducts: 0,
      activeSuppliers: 1,
      lowStockProducts: 2,
      outOfStockProducts: 1,
      totalUnits: 13,
      inventoryValue: "8642035.50",
    });
  });

  it("excludes archived products from inventory figures but reports them separately", async () => {
    await product("A", "10.00", 5, 0);
    const b = await product("B", "3.33", 3, 10); // low
    await setProductActive(b.id, false);

    expect(await metrics()).toMatchObject({
      activeProducts: 1,
      archivedProducts: 1,
      lowStockProducts: 0,
      totalUnits: 5,
      inventoryValue: "50.00",
    });
  });

  it("follows stock adjustments", async () => {
    const a = await product("A", "2.50", 4, 0);
    await adjustStock(a.id, { quantityChange: 6, reason: "Recount" }, adminId);
    expect(await metrics()).toMatchObject({ totalUnits: 10, inventoryValue: "25.00" });
  });

  it("returns low-stock products and recent movements", async () => {
    await product("A", "1.00", 50, 5);
    await product("B", "1.00", 2, 5);
    const res = await api<Envelope<{ lowStock: { sku: string }[]; recentMovements: { productSku: string }[] }>>(
      dashboard.GET as Handler,
      "/api/dashboard/inventory",
    );
    expect(res.body.data.lowStock.map((p) => p.sku)).toEqual(["B"]);
    expect(res.body.data.recentMovements.map((m) => m.productSku)).toEqual(["B", "A"]);
  });
});
