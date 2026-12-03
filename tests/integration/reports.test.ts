import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import * as expensesReportRoute from "@/app/api/reports/expenses/route";
import * as inventoryReportRoute from "@/app/api/reports/inventory/route";
import * as profitLossRoute from "@/app/api/reports/profit-loss/route";
import * as purchasesReportRoute from "@/app/api/reports/purchases/route";
import * as salesReportRoute from "@/app/api/reports/sales/route";
import * as movementsReportRoute from "@/app/api/reports/stock-movements/route";
import { addDaysIso, businessToday } from "@/lib/dates";
import { getDb } from "@/server/db";
import { createExpense, voidExpense } from "@/server/expenses/expenses";
import { getInventoryMetrics } from "@/server/inventory/dashboard";
import { setProductActive, updateProduct } from "@/server/inventory/products";
import { findLedgerDiscrepancies } from "@/server/inventory/stock";
import type { ExpenseReport } from "@/server/reports/expenses";
import type { InventoryReport } from "@/server/reports/inventory";
import { getProfitLossReport, type ProfitLossReport } from "@/server/reports/profit-loss";
import type { PurchaseReport } from "@/server/reports/purchases";
import type { SalesReport } from "@/server/reports/sales";
import { assertExportable, MAX_EXPORT_ROWS } from "@/server/reports/shared";
import type { StockMovementReport } from "@/server/reports/stock-movements";
import { getFinancialTotals } from "@/server/transactions/financials";
import { apiRequest } from "./helpers";
import type { Envelope, ErrorEnvelope, Handler } from "./inventory-api";
import { transactionFixtures } from "./transactions-fixtures";

const f = transactionFixtures();
const ids: Record<string, string> = {};
const NOV = "period=custom&from=2026-11-01&to=2026-11-30";

/**
 * Scenario (amounts in ETB):
 *   A: cost 100, price 150, 20 units · B: cost 10, price 25, 5 units (min 5)
 *   C: archived, 3 units at cost 1 · D: 0 units, min 2
 *   PUR-1 2026-11-02 Alpha: A 10 × 110            = 1100.00
 *   PUR-2 2026-11-20 Beta:  B 4 × 9.99            =   39.96
 *   SAL-1 2026-11-03: A 2 (150 / 110)             rev 300.00  cogs 220.00
 *   SAL-2 2026-11-21: A 1 (150/110), B 3 (25/9.99) rev 225.00  cogs 139.97
 *   SAL-3 2026-12-01: B 1 (25 / 9.99)             rev  25.00  cogs   9.99
 *   Expenses: Rent 1000.00 (11-05, cash), Electricity 250.50 (11-25, mobile money),
 *             Rent 999.00 (11-10, VOIDED), Transport 0.10 + Other 0.20 (12-01, bank)
 *   Afterwards A's prices change to cost 500 / price 999 (history must not change).
 */
async function seedScenario() {
  const db = getDb();
  for (const name of ["Rent", "Electricity", "Transport", "Other"]) {
    ids[name] = (await db.expenseCategory.create({ data: { name, isDefault: true } })).id;
  }
  const a = await f.product("A-1", { name: "Coke, 500ml", quantity: 20, cost: "100.00", price: "150.00" });
  const b = await f.product("B-1", { name: "Bread", quantity: 5, cost: "10.00", price: "25.00" });
  const c = await f.product("C-1", { name: "Old stock", quantity: 3, cost: "1.00", price: "2.00" });
  const d = await f.product("D-1", { name: "Empty shelf", quantity: 0, cost: "4.00", price: "6.00" });
  Object.assign(ids, { A: a.id, B: b.id, C: c.id, D: d.id });
  await updateProduct(b.id, { description: undefined, minStockLevel: 5 });
  await updateProduct(d.id, { description: undefined, minStockLevel: 2 });
  await setProductActive(c.id, false);
  ids.Alpha = await f.supplier("Alpha");
  ids.Beta = await f.supplier("Beta");

  const ok = (res: { status: number }) => expect(res.status).toBe(201);
  ok(await f.postPurchase({ purchaseDate: "2026-11-02", supplierId: ids.Alpha, items: [{ productId: a.id, quantity: 10, unitCost: "110.00" }] }));
  ok(await f.postPurchase({ purchaseDate: "2026-11-20", supplierId: ids.Beta, items: [{ productId: b.id, quantity: 4, unitCost: "9.99" }] }));
  ok(await f.postSale({ saleDate: "2026-11-03", items: [{ productId: a.id, quantity: 2 }] }));
  ok(await f.postSale({ saleDate: "2026-11-21", items: [{ productId: a.id, quantity: 1 }, { productId: b.id, quantity: 3 }] }));
  ok(await f.postSale({ saleDate: "2026-12-01", items: [{ productId: b.id, quantity: 1 }] }));

  const expense = (categoryId: string, amount: string, description: string, expenseDate: string, paymentMethod: "CASH" | "BANK_TRANSFER" | "MOBILE_MONEY" | "OTHER") =>
    createExpense({ categoryId, amount, description, expenseDate, paymentMethod, clientRequestId: randomUUID() }, f.state.adminId);
  await expense(ids.Rent as string, "1000.00", "November rent", "2026-11-05", "CASH");
  await expense(ids.Electricity as string, "250.50", "=HYPERLINK(\"http://evil\",\"bill\")", "2026-11-25", "MOBILE_MONEY");
  const duplicate = await expense(ids.Rent as string, "999.00", "Rent entered twice", "2026-11-10", "CASH");
  await voidExpense(duplicate.expense.id, "Duplicate", f.state.adminId);
  await expense(ids.Transport as string, "0.10", "-taxi, \"airport\"\nreturn", "2026-12-01", "BANK_TRANSFER");
  await expense(ids.Other as string, "0.20", "@misc", "2026-12-01", "BANK_TRANSFER");

  await updateProduct(a.id, { description: undefined, costPrice: "500.00", sellingPrice: "999.00" });
}

beforeEach(async () => {
  await f.setUp();
  await seedScenario();
});

function report<T>(handler: unknown, path: string) {
  return f.api<Envelope<T> & ErrorEnvelope>(handler as Handler, path);
}

async function csv(handler: unknown, path: string, cookie: string | null = f.state.cookie) {
  const response = await (handler as Handler)(apiRequest(path, { method: "GET", cookie }), undefined as never);
  const bytes = new Uint8Array(await response.arrayBuffer());
  // TextDecoder (like Response.text()) drops a leading BOM, so record it from the raw bytes.
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  return { status: response.status, headers: response.headers, bom, text: new TextDecoder().decode(bytes) };
}

/** Minimal RFC 4180 parser for assertions (handles quotes, escaped quotes and line breaks). */
function parseCsv(text: string): string[][] {
  const body = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\r" && body[i + 1] === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const summaryValue = (rows: string[][], label: string) => rows.find((r) => r[0] === label)?.[1];

describe("sales report", () => {
  it("uses sale-time snapshots and matches the dashboard for the same period", async () => {
    const res = await report<SalesReport>(salesReportRoute.GET, `/api/reports/sales?${NOV}`);
    expect(res.status).toBe(200);
    expect(res.body.data.range).toMatchObject({ period: "custom", from: "2026-11-01", to: "2026-11-30" });
    expect(res.body.data.summary).toEqual({
      salesCount: 2,
      itemsSold: 6,
      revenue: "525.00",
      cogs: "359.97",
      grossProfit: "165.03",
      averageSaleValue: "262.50",
    });
    const dashboard = await getFinancialTotals("2026-11-01", "2026-11-30");
    expect([dashboard.revenue, dashboard.cogs, dashboard.grossProfit, dashboard.salesCount]).toEqual(["525.00", "359.97", "165.03", 2]);

    expect(res.body.data.rows.items.map((r) => [r.reference, r.saleDate, r.quantity, r.revenue, r.cost, r.grossProfit])).toEqual([
      ["SAL-000002", "2026-11-21", 4, "225.00", "139.97", "85.03"],
      ["SAL-000001", "2026-11-03", 2, "300.00", "220.00", "80.00"],
    ]);
    expect(res.body.data.rows.items[0]?.items).toBe("Bread × 3; Coke, 500ml × 1");
  });

  it("all time, reference search, product filter, sorting and pagination (totals unaffected by paging)", async () => {
    const all = await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?period=all&pageSize=1");
    expect(all.body.data.summary).toMatchObject({ salesCount: 3, itemsSold: 7, revenue: "550.00", cogs: "369.96", grossProfit: "180.04" });
    expect(all.body.data.rows).toMatchObject({ total: 3, totalPages: 3, page: 1 });
    const page3 = await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?period=all&pageSize=1&page=3");
    expect(page3.body.data.rows.items.map((r) => r.reference)).toEqual(["SAL-000001"]);
    expect(page3.body.data.summary).toEqual(all.body.data.summary);

    expect((await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?period=all&q=sal-2")).body.data.rows.items.map((r) => r.reference)).toEqual(["SAL-000002"]);
    expect((await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?period=all&q=nonsense")).body.data.summary.salesCount).toBe(0);

    const bread = await report<SalesReport>(salesReportRoute.GET, `/api/reports/sales?period=all&productId=${ids.B}`);
    expect(bread.body.data.summary).toMatchObject({ salesCount: 2, itemsSold: 4, revenue: "100.00", cogs: "39.96", grossProfit: "60.04" });

    const byRevenue = await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?period=all&sort=revenue_desc");
    expect(byRevenue.body.data.rows.items.map((r) => r.revenue)).toEqual(["300.00", "225.00", "25.00"]);
    const byProfit = await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?period=all&sort=profit_desc");
    expect(byProfit.body.data.rows.items.map((r) => r.grossProfit)).toEqual(["85.03", "80.00", "15.01"]);
  });

  it("date presets resolve to empty periods without errors", async () => {
    const yesterday = await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?period=yesterday");
    expect(yesterday.status).toBe(200);
    expect(yesterday.body.data.range.from).toBe(addDaysIso(businessToday(), -1));
    const lastMonth = await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?from=2026-12-01&to=2026-12-01");
    expect(lastMonth.body.data.summary).toMatchObject({ salesCount: 1, revenue: "25.00", cogs: "9.99" });
  });
});

describe("purchase report", () => {
  it("totals, quantities, supplier and date filters from recorded purchase values", async () => {
    const res = await report<PurchaseReport>(purchasesReportRoute.GET, `/api/reports/purchases?${NOV}`);
    expect(res.body.data.summary).toEqual({ purchaseCount: 2, totalQuantity: 14, totalAmount: "1139.96", averagePurchaseValue: "569.98" });
    expect(res.body.data.rows.items.map((r) => [r.reference, r.supplierName, r.itemCount, r.totalQuantity, r.totalAmount])).toEqual([
      ["PUR-000002", "Beta", 1, 4, "39.96"],
      ["PUR-000001", "Alpha", 1, 10, "1100.00"],
    ]);
    const alpha = await report<PurchaseReport>(purchasesReportRoute.GET, `/api/reports/purchases?period=all&supplierId=${ids.Alpha}`);
    expect(alpha.body.data.summary).toMatchObject({ purchaseCount: 1, totalAmount: "1100.00" });
    const early = await report<PurchaseReport>(purchasesReportRoute.GET, "/api/reports/purchases?from=2026-11-01&to=2026-11-10");
    expect(early.body.data.rows.items.map((r) => r.reference)).toEqual(["PUR-000001"]);
    const byQty = await report<PurchaseReport>(purchasesReportRoute.GET, "/api/reports/purchases?period=all&sort=quantity_desc");
    expect(byQty.body.data.rows.items.map((r) => r.totalQuantity)).toEqual([10, 4]);
    // Current cost price of A is now 500; the purchase still shows 110 × 10.
    expect(alpha.body.data.rows.items[0]?.totalAmount).toBe("1100.00");
  });
});

describe("expense report", () => {
  it("valid totals exclude voided expenses; breakdowns add up to the total", async () => {
    const res = await report<ExpenseReport>(expensesReportRoute.GET, `/api/reports/expenses?${NOV}`);
    const s = res.body.data.summary;
    expect(s).toMatchObject({ expenseCount: 2, totalAmount: "1250.50", averageAmount: "625.25", voidedCount: 1, voidedAmount: "999.00" });
    expect(s.byCategory.map((c) => [c.label, c.count, c.amount, c.percent])).toEqual([
      ["Rent", 1, "1000.00", "80.0"],
      ["Electricity", 1, "250.50", "20.0"],
    ]);
    expect(s.byPaymentMethod.map((m) => [m.key, m.amount])).toEqual([
      ["CASH", "1000.00"],
      ["MOBILE_MONEY", "250.50"],
    ]);
    const sum = (lines: { amount: string }[]) => lines.reduce((acc, l) => acc + Math.round(Number(l.amount) * 100), 0);
    expect(sum(s.byCategory)).toBe(125050);
    expect(sum(s.byPaymentMethod)).toBe(125050);
    expect(res.body.data.rows.items.every((e) => e.status === "RECORDED")).toBe(true);

    const dashboard = await getFinancialTotals("2026-11-01", "2026-11-30");
    expect(dashboard.expensesTotal).toBe(s.totalAmount);
  });

  it("filters by category, payment method, search and status (voided can be inspected but never counted)", async () => {
    const voided = await report<ExpenseReport>(expensesReportRoute.GET, `/api/reports/expenses?${NOV}&status=voided`);
    expect(voided.body.data.rows.items.map((e) => [e.description, e.status, e.voidReason])).toEqual([["Rent entered twice", "VOIDED", "Duplicate"]]);
    expect(voided.body.data.summary.totalAmount).toBe("1250.50");

    const rent = await report<ExpenseReport>(expensesReportRoute.GET, `/api/reports/expenses?period=all&categoryId=${ids.Rent}&status=all`);
    expect(rent.body.data.rows.total).toBe(2);
    expect(rent.body.data.summary).toMatchObject({ totalAmount: "1000.00", expenseCount: 1, voidedCount: 1 });

    const bank = await report<ExpenseReport>(expensesReportRoute.GET, "/api/reports/expenses?period=all&paymentMethod=BANK_TRANSFER");
    expect(bank.body.data.summary).toMatchObject({ totalAmount: "0.30", expenseCount: 2, averageAmount: "0.15" });

    const search = await report<ExpenseReport>(expensesReportRoute.GET, "/api/reports/expenses?period=all&q=november");
    expect(search.body.data.rows.items.map((e) => e.reference)).toEqual(["EXP-000001"]);
    const december = await report<ExpenseReport>(expensesReportRoute.GET, "/api/reports/expenses?from=2026-12-01&to=2026-12-31&sort=amount_asc");
    expect(december.body.data.rows.items.map((e) => e.amount)).toEqual(["0.10", "0.20"]);

    // Records and revision history are untouched by reporting.
    expect(await getDb().expense.count()).toBe(5);
    expect(await getDb().expenseRevision.count()).toBe(0);
  });
});

describe("profit and loss", () => {
  it("revenue − COGS = gross profit; gross − valid expenses = net; purchases not subtracted; equals the dashboard", async () => {
    const res = await report<ProfitLossReport>(profitLossRoute.GET, `/api/reports/profit-loss?${NOV}`);
    const r = res.body.data;
    expect(r.totals).toEqual({
      salesCount: 2,
      revenue: "525.00",
      cogs: "359.97",
      grossProfit: "165.03",
      expensesCount: 2,
      expensesTotal: "1250.50",
      netProfit: "-1085.47",
      purchasesCount: 2,
      purchasesTotal: "1139.96",
    });
    expect(r.totals).toEqual(await getFinancialTotals("2026-11-01", "2026-11-30"));
    expect(r.grossMargin).toBe("31.43");
    expect(r.netMargin).toBe("-206.76");
    expect(r.expensesByCategory.map((c) => [c.name, c.amount])).toEqual([
      ["Rent", "1000.00"],
      ["Electricity", "250.50"],
    ]);
  });

  it("zero revenue gives null margins and exact decimal expenses", async () => {
    const res = await report<ProfitLossReport>(profitLossRoute.GET, "/api/reports/profit-loss?from=2026-11-04&to=2026-11-05");
    expect(res.body.data.totals).toMatchObject({ revenue: "0.00", expensesTotal: "1000.00", netProfit: "-1000.00" });
    expect([res.body.data.grossMargin, res.body.data.netMargin]).toEqual([null, null]);
    const dec = await report<ProfitLossReport>(profitLossRoute.GET, "/api/reports/profit-loss?from=2026-12-01&to=2026-12-01");
    expect(dec.body.data.totals).toMatchObject({ revenue: "25.00", cogs: "9.99", grossProfit: "15.01", expensesTotal: "0.30", netProfit: "14.71" });
    expect(dec.body.data.netMargin).toBe("58.84");
  });

  it("Addis Ababa day and month boundaries", async () => {
    // 2026-11-30 21:00 UTC = 1 December 00:00 in Addis Ababa
    const lateNov = await getProfitLossReport({ period: "today", format: "json" }, { now: new Date("2026-11-30T20:59:00Z") });
    expect(lateNov.range).toMatchObject({ from: "2026-11-30", to: "2026-11-30" });
    const firstDec = await getProfitLossReport({ period: "today", format: "json" }, { now: new Date("2026-11-30T21:00:00Z") });
    expect(firstDec.range).toMatchObject({ from: "2026-12-01" });
    expect(firstDec.totals).toMatchObject({ revenue: "25.00", expensesTotal: "0.30" });

    const lastMonth = await getProfitLossReport({ period: "last_month", format: "json" }, { now: new Date("2026-11-30T21:30:00Z") });
    expect(lastMonth.range).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(lastMonth.totals.netProfit).toBe("-1085.47");
    const thisMonthLate = await getProfitLossReport({ period: "this_month", format: "json" }, { now: new Date("2026-11-30T20:00:00Z") });
    expect(thisMonthLate.totals.revenue).toBe("525.00");
  });
});

describe("inventory report", () => {
  it("values active stock at current prices, counts low/out stock and matches the dashboard", async () => {
    const res = await report<InventoryReport>(inventoryReportRoute.GET, "/api/reports/inventory");
    // A: 27 units × 500 / 999 · B: 5 × 9.99 / 25 · D: 0 · C archived (excluded)
    expect(res.body.data.summary).toEqual({
      activeProducts: 3,
      totalUnits: 32,
      costValue: "13549.95",
      salesValue: "27098.00",
      lowStockProducts: 2,
      outOfStockProducts: 1,
      archivedProducts: 1,
    });
    const dashboard = await getInventoryMetrics();
    expect(dashboard).toMatchObject({ inventoryValue: "13549.95", totalUnits: 32, lowStockProducts: 2, outOfStockProducts: 1 });
    expect(res.body.data.rows.items.map((p) => [p.sku, p.quantity, p.costValue, p.salesValue, p.stockStatus])).toEqual([
      ["B-1", 5, "49.95", "125.00", "low"],
      ["A-1", 27, "13500.00", "26973.00", "in"],
      ["D-1", 0, "0.00", "0.00", "out"],
    ]);
  });

  it("search, category, stock and status filters; archived listed but never totalled", async () => {
    const archived = await report<InventoryReport>(inventoryReportRoute.GET, "/api/reports/inventory?status=archived");
    expect(archived.body.data.rows.items.map((p) => [p.sku, p.isActive])).toEqual([["C-1", false]]);
    expect(archived.body.data.summary.costValue).toBe("13549.95");
    expect((await report<InventoryReport>(inventoryReportRoute.GET, "/api/reports/inventory?stock=low")).body.data.rows.items.map((p) => p.sku)).toEqual(["B-1", "D-1"]);
    expect((await report<InventoryReport>(inventoryReportRoute.GET, "/api/reports/inventory?stock=out")).body.data.summary).toMatchObject({ activeProducts: 1, totalUnits: 0 });
    const search = await report<InventoryReport>(inventoryReportRoute.GET, "/api/reports/inventory?q=a-1");
    expect(search.body.data.rows.items.map((p) => p.sku)).toEqual(["A-1"]);
    expect(search.body.data.summary).toMatchObject({ activeProducts: 1, costValue: "13500.00" });
    expect((await report<InventoryReport>(inventoryReportRoute.GET, "/api/reports/inventory?q=100%25")).body.data.rows.total).toBe(0);
    expect((await report<InventoryReport>(inventoryReportRoute.GET, `/api/reports/inventory?categoryId=${f.state.categoryId}`)).body.data.rows.total).toBe(3);
    const byValue = await report<InventoryReport>(inventoryReportRoute.GET, "/api/reports/inventory?sort=sales_value_desc&status=all");
    expect(byValue.body.data.rows.items.map((p) => p.sku)).toEqual(["A-1", "B-1", "C-1", "D-1"]);
  });
});

describe("stock movement report", () => {
  it("reads the ledger with before/change/after, filters and paging", async () => {
    const res = await report<StockMovementReport>(movementsReportRoute.GET, `/api/reports/stock-movements?period=today&productId=${ids.B}&sort=oldest`);
    expect(res.status).toBe(200);
    expect(res.body.data.rows.items.map((m) => [m.type, m.quantityBefore, m.quantityChange, m.quantityAfter, m.purchaseReference ?? m.saleReference])).toEqual([
      ["OPENING", 0, 5, 5, null],
      ["PURCHASE", 5, 4, 9, "PUR-000002"],
      ["SALE", 9, -3, 6, "SAL-000002"],
      ["SALE", 6, -1, 5, "SAL-000003"],
    ]);
    expect(res.body.data.summary).toMatchObject({ movementCount: 4, unitsIn: 9, unitsOut: 4, netChange: 5 });

    const all = await report<StockMovementReport>(movementsReportRoute.GET, "/api/reports/stock-movements?period=all&pageSize=2");
    expect(all.body.data.rows).toMatchObject({ total: 10, totalPages: 5 });
    expect(all.body.data.summary.byType.map((x) => [x.type, x.count, x.netChange])).toEqual([
      ["OPENING", 4, 28],
      ["PURCHASE", 2, 14],
      ["SALE", 4, -7],
    ]);
    expect(all.body.data.summary.netChange).toBe(35);

    expect((await report<StockMovementReport>(movementsReportRoute.GET, "/api/reports/stock-movements?period=all&type=SALE")).body.data.rows.total).toBe(4);
    expect((await report<StockMovementReport>(movementsReportRoute.GET, "/api/reports/stock-movements?period=all&q=bread")).body.data.rows.total).toBe(4);
    expect((await report<StockMovementReport>(movementsReportRoute.GET, "/api/reports/stock-movements?period=all&q=c-1")).body.data.rows.total).toBe(1);
    const tomorrow = addDaysIso(businessToday(), 1);
    expect((await report<StockMovementReport>(movementsReportRoute.GET, `/api/reports/stock-movements?from=${tomorrow}`)).body.data.rows.total).toBe(0);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });
});

describe("CSV exports", () => {
  it("sales export contains every matching row (not just one page) and the same totals", async () => {
    const json = await report<SalesReport>(salesReportRoute.GET, "/api/reports/sales?period=all&pageSize=1");
    const res = await csv(salesReportRoute.GET, "/api/reports/sales?period=all&pageSize=1&page=2&format=csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="sales-report_all-time.csv"');
    expect(res.headers.get("cache-control")).toBe("no-store");
    const rows = parseCsv(res.text);
    expect(rows[0]).toEqual(["MiniStock sales report"]);
    expect(summaryValue(rows, "Sales revenue")).toBe(json.body.data.summary.revenue);
    expect(summaryValue(rows, "Cost of goods sold")).toBe("369.96");
    expect(summaryValue(rows, "Gross profit")).toBe("180.04");
    const header = rows.findIndex((r) => r[0] === "Reference");
    expect(rows[header]).toEqual(["Reference", "Sale date", "Items", "Lines", "Quantity", "Revenue (ETB)", "Cost (ETB)", "Gross profit (ETB)"]);
    const data = rows.slice(header + 1).filter((r) => r.length > 1);
    expect(data.map((r) => r[0])).toEqual(["SAL-000003", "SAL-000002", "SAL-000001"]);
    expect(data[1]).toEqual(["SAL-000002", "2026-11-21", "Bread × 3; Coke, 500ml × 1", "2", "4", "225.00", "139.97", "85.03"]);
    const revenueSum = data.reduce((acc, r) => acc + Math.round(Number(r[5]) * 100), 0);
    expect(revenueSum).toBe(55000);
  });

  it("escapes text and neutralizes formula injection; numbers stay numeric", async () => {
    const res = await csv(expensesReportRoute.GET, "/api/reports/expenses?period=all&status=all&format=csv");
    expect(res.bom).toBe(true);
    expect(res.text).toContain(`"'=HYPERLINK(""http://evil"",""bill"")"`);
    expect(res.text).toContain(`"'-taxi, ""airport""\nreturn"`);
    expect(res.text).toContain(",'@misc,");
    const rows = parseCsv(res.text);
    expect(summaryValue(rows, "Total valid expenses")).toBe("1250.80");
    expect(summaryValue(rows, "Voided amount (excluded)")).toBe("999.00");
    const header = rows.findIndex((r) => r[0] === "Reference");
    const data = rows.slice(header + 1).filter((r) => r.length > 1);
    expect(data).toHaveLength(5);
    expect(data.find((r) => r[6] === "Voided")?.[7]).toBe("Duplicate");
    expect(rows.find((r) => r[0] === "Rent")).toEqual(["Rent", "1", "1000.00", "79.9"]);
  });

  it("every report exports with its filters and summary", async () => {
    const cases: [unknown, string, string, string][] = [
      [purchasesReportRoute.GET, `/api/reports/purchases?${NOV}&format=csv`, "Total purchase amount", "1139.96"],
      [profitLossRoute.GET, `/api/reports/profit-loss?${NOV}&format=csv`, "Net profit", "-1085.47"],
      [inventoryReportRoute.GET, "/api/reports/inventory?format=csv", "Potential sales value", "27098.00"],
      [movementsReportRoute.GET, "/api/reports/stock-movements?period=all&format=csv", "Net change", "35"],
    ];
    for (const [handler, path, label, value] of cases) {
      const res = await csv(handler, path);
      expect(res.status).toBe(200);
      expect(summaryValue(parseCsv(res.text), label)).toBe(value);
    }
    const pl = parseCsv((await csv(profitLossRoute.GET, `/api/reports/profit-loss?${NOV}&format=csv`)).text);
    expect(summaryValue(pl, "Gross profit margin (%)")).toBe("31.43");
    expect(summaryValue(pl, "Purchases (information only)")).toBe("1139.96");
    const movements = parseCsv((await csv(movementsReportRoute.GET, "/api/reports/stock-movements?period=all&format=csv")).text);
    expect(movements.filter((r) => r[3] === "Sale")).toHaveLength(4);
  });

  it("refuses exports larger than the limit", () => {
    expect(() => assertExportable(MAX_EXPORT_ROWS)).not.toThrow();
    expect(() => assertExportable(MAX_EXPORT_ROWS + 1)).toThrow(/EXPORT_TOO_LARGE|limit/);
  });
});

describe("security and read-only behaviour", () => {
  const endpoints: [unknown, string][] = [
    [salesReportRoute.GET, "/api/reports/sales"],
    [purchasesReportRoute.GET, "/api/reports/purchases"],
    [expensesReportRoute.GET, "/api/reports/expenses"],
    [profitLossRoute.GET, "/api/reports/profit-loss"],
    [inventoryReportRoute.GET, "/api/reports/inventory"],
    [movementsReportRoute.GET, "/api/reports/stock-movements"],
  ];

  it("JSON and CSV require a session (401, no data)", async () => {
    for (const [handler, path] of endpoints) {
      for (const suffix of ["", "?format=csv"]) {
        const res = await csv(handler, path + suffix, null);
        expect(res.status).toBe(401);
        expect(res.text).not.toContain("SAL-0000");
        expect(JSON.parse(res.text).error.code).toBe("UNAUTHENTICATED");
      }
    }
  });

  it("rejects invalid filters with 422 for JSON and CSV", async () => {
    const bad = [
      "/api/reports/sales?period=forever",
      "/api/reports/sales?from=2026-13-01",
      "/api/reports/sales?from=2026-12-31&to=2026-01-01&format=csv",
      "/api/reports/purchases?supplierId=;DROP TABLE",
      "/api/reports/expenses?paymentMethod=GOLD",
      "/api/reports/profit-loss?period=custom",
      "/api/reports/inventory?sort=price",
      "/api/reports/stock-movements?type=GIFT&format=csv",
      "/api/reports/sales?pageSize=5000",
    ];
    const handlers: Record<string, unknown> = Object.fromEntries(endpoints.map(([h, p]) => [p, h]));
    for (const path of bad) {
      const res = await report(handlers[path.split("?")[0] as string], path);
      expect(res.status, path).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
    }
  });

  it("does not expose internal or sensitive fields", async () => {
    for (const [handler, path] of endpoints) {
      const json = JSON.stringify((await report(handler, `${path}${path.includes("inventory") ? "" : "?period=all"}`)).body);
      expect(json).not.toMatch(/clientRequestId|passwordHash|tokenHash|createdById|voidedById/);
      const text = (await csv(handler, `${path}?format=csv${path.includes("inventory") ? "" : "&period=all"}`)).text;
      expect(text).not.toMatch(/clientRequestId|passwordHash|tokenHash/);
    }
  });

  it("running every report (and export) changes nothing", async () => {
    const db = getDb();
    const snapshot = async () => ({
      products: await db.product.findMany({ select: { id: true, quantity: true, costPrice: true, updatedAt: true }, orderBy: { id: "asc" } }),
      movements: await db.stockMovement.findMany({ orderBy: { sequence: "asc" } }),
      sales: await db.sale.count(),
      purchases: await db.purchase.count(),
      expenses: await db.expense.findMany({ orderBy: { number: "asc" } }),
      revisions: await db.expenseRevision.count(),
    });
    const before = await snapshot();
    for (const [handler, path] of endpoints) {
      await report(handler, `${path}?${path.includes("inventory") ? "" : "period=all"}`);
      await csv(handler, `${path}?format=csv`);
    }
    expect(await snapshot()).toEqual(before);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });
});
