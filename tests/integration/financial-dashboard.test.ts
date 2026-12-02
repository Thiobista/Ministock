import { beforeEach, describe, expect, it } from "vitest";
import * as financialRoute from "@/app/api/dashboard/financial/route";
import * as inventoryRoute from "@/app/api/dashboard/inventory/route";
import * as purchaseItemRoute from "@/app/api/purchases/[id]/route";
import * as purchasesRoute from "@/app/api/purchases/route";
import * as saleItemRoute from "@/app/api/sales/[id]/route";
import * as salesRoute from "@/app/api/sales/route";
import * as movementsRoute from "@/app/api/stock-movements/route";
import { businessToday } from "@/lib/dates";
import type { InventoryMetrics } from "@/server/inventory/dashboard";
import { updateProduct } from "@/server/inventory/products";
import { adjustStock, findLedgerDiscrepancies, type StockMovementDto } from "@/server/inventory/stock";
import type { Page } from "@/server/pagination";
import type { FinancialMetrics } from "@/server/transactions/financials";
import type { PurchaseSummaryDto } from "@/server/transactions/purchases";
import type { SaleSummaryDto } from "@/server/transactions/sales";
import type { Envelope, ErrorEnvelope, Handler } from "./inventory-api";
import { transactionFixtures } from "./transactions-fixtures";

const f = transactionFixtures();

beforeEach(f.setUp);

interface FinancialResponse {
  metrics: FinancialMetrics;
  recentSales: SaleSummaryDto[];
  recentPurchases: PurchaseSummaryDto[];
}

async function financial(): Promise<FinancialResponse> {
  const res = await f.api<Envelope<FinancialResponse>>(financialRoute.GET as Handler, "/api/dashboard/financial");
  expect(res.status).toBe(200);
  return res.body.data;
}

const ZERO = {
  salesCount: 0,
  revenue: "0.00",
  cogs: "0.00",
  grossProfit: "0.00",
  expensesCount: 0,
  expensesTotal: "0.00",
  netProfit: "0.00",
  purchasesCount: 0,
  purchasesTotal: "0.00",
};

describe("financial dashboard", () => {
  it("is all zeros with empty recent lists when there are no transactions", async () => {
    const data = await financial();
    expect(data.metrics).toEqual({
      businessDate: businessToday(),
      monthStart: `${businessToday().slice(0, 7)}-01`,
      today: ZERO,
      thisMonth: ZERO,
      allTime: ZERO,
    });
    expect(data.recentSales).toEqual([]);
    expect(data.recentPurchases).toEqual([]);
  });

  it("computes revenue, COGS and gross profit from snapshots; purchases are not subtracted from profit", async () => {
    const p = await f.product("EX", { quantity: 20, cost: "100.00", price: "150.00" });
    await f.postPurchase({ purchaseDate: "2026-01-02", items: [{ productId: p.id, quantity: 10, unitCost: "110.00" }] });
    await f.postSale({ saleDate: "2026-01-03", items: [{ productId: p.id, quantity: 2 }] });

    // Later price changes do not touch recorded figures.
    await updateProduct(p.id, { description: undefined, costPrice: "1.00", sellingPrice: "2.00" });

    const data = await financial();
    expect(data.metrics.allTime).toEqual({
      salesCount: 1,
      revenue: "300.00",
      cogs: "220.00",
      grossProfit: "80.00",
      expensesCount: 0,
      expensesTotal: "0.00",
      netProfit: "80.00",
      purchasesCount: 1,
      purchasesTotal: "1100.00",
    });
    expect(data.recentSales.map((s) => s.reference)).toEqual(["SAL-000001"]);
    expect(data.recentPurchases.map((s) => s.reference)).toEqual(["PUR-000001"]);
  });

  it("splits today (business date) from all time", async () => {
    const p = await f.product("T", { quantity: 50, cost: "4.00", price: "10.00" });
    await f.postSale({ saleDate: "2026-01-01", items: [{ productId: p.id, quantity: 5 }] });
    await f.postSale({ saleDate: businessToday(), items: [{ productId: p.id, quantity: 2 }] });
    await f.postPurchase({ purchaseDate: businessToday(), items: [{ productId: p.id, quantity: 1, unitCost: "0.10" }] });

    const { metrics } = await financial();
    expect(metrics.today).toEqual({
      salesCount: 1,
      revenue: "20.00",
      cogs: "8.00",
      grossProfit: "12.00",
      expensesCount: 0,
      expensesTotal: "0.00",
      netProfit: "12.00",
      purchasesCount: 1,
      purchasesTotal: "0.10",
    });
    expect(metrics.allTime).toMatchObject({ salesCount: 2, revenue: "70.00", cogs: "28.00", grossProfit: "42.00" });
  });

  it("inventory value follows purchases (new cost price) and sales", async () => {
    const p = await f.product("INV", { quantity: 20, cost: "100.00", price: "150.00" });
    await f.postPurchase({ items: [{ productId: p.id, quantity: 10, unitCost: "110.00" }] });
    await f.postSale({ items: [{ productId: p.id, quantity: 2 }] });
    const res = await f.api<Envelope<{ metrics: InventoryMetrics }>>(inventoryRoute.GET as Handler, "/api/dashboard/inventory");
    // 28 units × current cost 110.00
    expect(res.body.data.metrics).toMatchObject({ totalUnits: 28, inventoryValue: "3080.00" });
  });
});

describe("stock ledger integration", () => {
  it("opening, adjustment, purchase and sale movements reconcile with the product quantity", async () => {
    const p = await f.product("LED", { quantity: 5 });
    await adjustStock(p.id, { quantityChange: 2, reason: "Recount" }, f.state.adminId);
    const purchase = (await f.postPurchase({ items: [{ productId: p.id, quantity: 10, unitCost: "1" }] })).body.data.purchase;
    const sale = (await f.postSale({ items: [{ productId: p.id, quantity: 4 }] })).body.data.sale;
    await adjustStock(p.id, { quantityChange: -3, reason: "Damaged" }, f.state.adminId);

    const res = await f.api<Envelope<Page<StockMovementDto>>>(movementsRoute.GET as Handler, `/api/stock-movements?productId=${p.id}`);
    expect(res.body.data.items.map((m) => [m.type, m.quantityBefore, m.quantityChange, m.quantityAfter])).toEqual([
      ["ADJUSTMENT", 13, -3, 10],
      ["SALE", 17, -4, 13],
      ["PURCHASE", 7, 10, 17],
      ["ADJUSTMENT", 5, 2, 7],
      ["OPENING", 0, 5, 5],
    ]);
    expect(res.body.data.items[1]).toMatchObject({ saleId: sale.id, saleReference: "SAL-000001", purchaseId: null });
    expect(res.body.data.items[2]).toMatchObject({ purchaseId: purchase.id, purchaseReference: "PUR-000001", saleId: null });

    const purchasesOnly = await f.api<Envelope<Page<StockMovementDto>>>(movementsRoute.GET as Handler, "/api/stock-movements?type=PURCHASE");
    expect(purchasesOnly.body.data.total).toBe(1);
    expect((await f.productRow(p.id)).quantity).toBe(10);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });
});

describe("security", () => {
  const protectedReads: [string, Handler, string, Record<string, string> | undefined][] = [
    ["GET /api/purchases", purchasesRoute.GET as Handler, "/api/purchases", undefined],
    ["GET /api/purchases/:id", purchaseItemRoute.GET as Handler, "/api/purchases/cnonexistentpurchase00000", { id: "cnonexistentpurchase00000" }],
    ["GET /api/sales", salesRoute.GET as Handler, "/api/sales", undefined],
    ["GET /api/sales/:id", saleItemRoute.GET as Handler, "/api/sales/cnonexistentsale000000000", { id: "cnonexistentsale000000000" }],
    ["GET /api/dashboard/financial", financialRoute.GET as Handler, "/api/dashboard/financial", undefined],
  ];

  it.each(protectedReads)("%s requires a session (401)", async (_name, handler, path, params) => {
    const res = await f.api<ErrorEnvelope>(handler, path, { noAuth: true, params });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("creating a purchase or sale requires a session and records nothing otherwise", async () => {
    const p = await f.product("SEC", { quantity: 5 });
    const purchase = await f.postPurchase({ items: [{ productId: p.id, quantity: 1, unitCost: "1" }] }, { noAuth: true });
    const sale = await f.postSale({ items: [{ productId: p.id, quantity: 1 }] }, { noAuth: true });
    expect([purchase.status, sale.status]).toEqual([401, 401]);
    expect(await f.counts()).toMatchObject({ purchases: 0, sales: 0 });
    expect((await f.productRow(p.id)).quantity).toBe(5);
  });

  it("rejects cross-origin writes (CSRF) even with a valid session", async () => {
    const p = await f.product("CSRF", { quantity: 5 });
    const purchase = await f.postPurchase({ items: [{ productId: p.id, quantity: 1, unitCost: "1" }] }, { origin: "https://evil.example" });
    const sale = await f.postSale({ items: [{ productId: p.id, quantity: 1 }] }, { origin: "https://evil.example" });
    expect([purchase.status, sale.status]).toEqual([403, 403]);
    expect(await f.counts()).toMatchObject({ purchases: 0, sales: 0 });
  });

  it("purchases and sales have no update or delete endpoints", () => {
    for (const mod of [purchasesRoute, purchaseItemRoute, salesRoute, saleItemRoute]) {
      expect(Object.keys(mod).filter((k) => ["PUT", "PATCH", "DELETE"].includes(k))).toEqual([]);
    }
  });

  it("errors never expose database details", async () => {
    const p = await f.product("LEAK", { quantity: 1 });
    const res = await f.postSale({ items: [{ productId: p.id, quantity: 2 }] });
    expect(JSON.stringify(res.body)).not.toMatch(/UPDATE|SELECT|Product"|postgres|prisma/i);
  });
});
