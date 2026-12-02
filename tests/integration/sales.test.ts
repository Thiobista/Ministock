import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import * as saleItemRoute from "@/app/api/sales/[id]/route";
import * as salesRoute from "@/app/api/sales/route";
import { getDb } from "@/server/db";
import { setProductActive, updateProduct } from "@/server/inventory/products";
import { adjustStock, findLedgerDiscrepancies } from "@/server/inventory/stock";
import type { Page } from "@/server/pagination";
import { createSale, type SaleDetailDto, type SaleSummaryDto } from "@/server/transactions/sales";
import type { Envelope, ErrorEnvelope, Handler } from "./inventory-api";
import { transactionFixtures } from "./transactions-fixtures";

const f = transactionFixtures();

beforeEach(f.setUp);

describe("creating a sale", () => {
  it("follows the worked example: purchase at 110, sell 2 at 150 → revenue 300, COGS 220, profit 80, 28 left", async () => {
    const p = await f.product("EX", { quantity: 20, cost: "100.00", price: "150.00", name: "Example" });
    const purchase = await f.postPurchase({ items: [{ productId: p.id, quantity: 10, unitCost: "110.00" }] });
    expect(purchase.status).toBe(201);

    const res = await f.postSale({ items: [{ productId: p.id, quantity: 2 }] });
    expect(res.status).toBe(201);
    const sale = res.body.data.sale;
    expect(sale).toMatchObject({
      reference: "SAL-000001",
      saleDate: "2026-01-16",
      itemCount: 1,
      totalAmount: "300.00",
      totalCost: "220.00",
      grossProfit: "80.00",
    });
    expect(sale.items[0]).toMatchObject({
      productName: "Example",
      productSku: "EX",
      quantity: 2,
      unitPrice: "150.00",
      unitCost: "110.00",
      lineTotal: "300.00",
      costTotal: "220.00",
      grossProfit: "80.00",
    });
    expect((await f.productRow(p.id)).quantity).toBe(28);

    // Changing current prices later never changes the recorded sale.
    await updateProduct(p.id, { description: undefined, costPrice: "500.00", sellingPrice: "999.00", name: "Renamed" });
    const detail = await f.api<Envelope<SaleDetailDto>>(saleItemRoute.GET as Handler, `/api/sales/${sale.id}`, { params: { id: sale.id } });
    expect(detail.body.data).toMatchObject({ totalAmount: "300.00", totalCost: "220.00", grossProfit: "80.00" });
    expect(detail.body.data.items[0]).toMatchObject({ productName: "Example", unitPrice: "150.00", unitCost: "110.00" });
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("sells multiple items, decreases each stock and writes one SALE movement per item", async () => {
    const a = await f.product("SA", { quantity: 10, cost: "0.10", price: "0.30" });
    const b = await f.product("SB", { quantity: 5, cost: "19.99", price: "25.50" });

    const res = await f.postSale({ notes: "Walk-in customer", items: [{ productId: a.id, quantity: 3 }, { productId: b.id, quantity: 5 }] });
    expect(res.status).toBe(201);
    const sale = res.body.data.sale;
    // 3 × 0.30 + 5 × 25.50 = 0.90 + 127.50; COGS 3 × 0.10 + 5 × 19.99 = 0.30 + 99.95
    expect(sale).toMatchObject({ itemCount: 2, totalAmount: "128.40", totalCost: "100.25", grossProfit: "28.15", notes: "Walk-in customer" });

    expect((await f.productRow(a.id)).quantity).toBe(7);
    expect((await f.productRow(b.id)).quantity).toBe(0);
    const movements = await getDb().stockMovement.findMany({ where: { saleId: sale.id }, orderBy: { productId: "asc" } });
    expect(movements.map((m) => [m.type, m.productId, m.quantityChange, m.quantityAfter])).toEqual(
      [
        ["SALE", a.id, -3, 7],
        ["SALE", b.id, -5, 0],
      ].sort((x, y) => (String(x[1]) < String(y[1]) ? -1 : 1)),
    );
    expect(movements.every((m) => m.purchaseId === null && m.createdById === f.state.adminId)).toBe(true);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("can sell at a loss; gross profit is negative, never clamped", async () => {
    const p = await f.product("LOSS", { quantity: 1, cost: "10.00", price: "7.50" });
    const res = await f.postSale({ items: [{ productId: p.id, quantity: 1 }] });
    expect(res.body.data.sale.grossProfit).toBe("-2.50");
  });
});

describe("stock rules", () => {
  it("rejects a sale larger than the available stock with INSUFFICIENT_STOCK on that line", async () => {
    const p = await f.product("LOW", { quantity: 3, name: "Low item" });
    const res = await f.postSale({ items: [{ productId: p.id, quantity: 4 }] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(res.body.error.message).toContain("3 available");
    expect(res.body.error.details?.fieldErrors["items.0.quantity"]).toEqual(["Only 3 in stock."]);
    expect((await f.productRow(p.id)).quantity).toBe(3);
    expect(await f.counts()).toMatchObject({ sales: 0, saleItems: 0, movements: 1 });

    // Selling exactly the available stock is fine.
    expect((await f.postSale({ items: [{ productId: p.id, quantity: 3 }] })).status).toBe(201);
    expect((await f.productRow(p.id)).quantity).toBe(0);
  });

  it("rolls back the whole multi-item sale when one line has insufficient stock", async () => {
    const x = await f.product("M1", { quantity: 10 });
    const y = await f.product("M2", { quantity: 10 });
    // Products are changed in ascending id order: make the short line the one
    // processed LAST, after the other product was already decremented.
    const [ok, short] = [x, y].sort((m, n) => (m.id < n.id ? -1 : 1)) as [typeof x, typeof y];

    const res = await f.postSale({ items: [{ productId: short.id, quantity: 11 }, { productId: ok.id, quantity: 4 }] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(res.body.error.details?.fieldErrors).toHaveProperty(["items.0.quantity"]);
    expect((await f.productRow(ok.id)).quantity).toBe(10);
    expect((await f.productRow(short.id)).quantity).toBe(10);
    expect(await f.counts()).toMatchObject({ sales: 0, saleItems: 0 });
    expect(await getDb().stockMovement.count({ where: { type: "SALE" } })).toBe(0);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("rejects archived and unknown products", async () => {
    const p = await f.product("GONE", { quantity: 5 });
    await setProductActive(p.id, false);
    const archived = await f.postSale({ items: [{ productId: p.id, quantity: 1 }] });
    expect(archived.status).toBe(422);
    expect(archived.body.error.code).toBe("PRODUCT_ARCHIVED");

    const unknown = await f.postSale({ items: [{ productId: "cnonexistentproduct000000", quantity: 1 }] });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe("PRODUCT_NOT_FOUND");
    expect((await f.productRow(p.id)).quantity).toBe(5);
  });

  it("concurrent sales never oversell: exactly the available units are sold", async () => {
    const p = await f.product("HOT", { quantity: 10, cost: "1.00", price: "2.00" });
    const results = await Promise.all(Array.from({ length: 25 }, () => f.postSale({ items: [{ productId: p.id, quantity: 1 }] })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    expect(results.filter((r) => r.status === 422 && r.body.error.code === "INSUFFICIENT_STOCK")).toHaveLength(15);
    expect((await f.productRow(p.id)).quantity).toBe(0);

    const ledger = await getDb().stockMovement.findMany({ where: { productId: p.id }, orderBy: { sequence: "asc" } });
    expect(ledger.map((m) => m.quantityAfter)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(await getDb().sale.count()).toBe(10);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("concurrent multi-item sales, purchases and adjustments keep stock non-negative and the ledger consistent", async () => {
    const a = await f.product("CA", { quantity: 6 });
    const b = await f.product("CB", { quantity: 6 });
    const work = [
      ...Array.from({ length: 8 }, (_, i) =>
        f.postSale({
          items: i % 2 === 0
            ? [{ productId: a.id, quantity: 2 }, { productId: b.id, quantity: 1 }]
            : [{ productId: b.id, quantity: 2 }, { productId: a.id, quantity: 1 }],
        }),
      ),
      f.postPurchase({ items: [{ productId: b.id, quantity: 3, unitCost: "1" }, { productId: a.id, quantity: 3, unitCost: "1" }] }),
      adjustStock(a.id, { quantityChange: -1, reason: "Breakage" }, f.state.adminId).catch(() => null),
    ];
    const results = await Promise.all(work);
    const statuses = results.slice(0, 8).map((r) => (r as { status: number }).status);
    expect(statuses.every((s) => s === 201 || s === 422)).toBe(true);

    for (const id of [a.id, b.id]) {
      const ledger = await getDb().stockMovement.findMany({ where: { productId: id }, orderBy: { sequence: "asc" } });
      let running = 0;
      for (const m of ledger) {
        running += m.quantityChange;
        expect(m.quantityAfter).toBe(running);
        expect(running).toBeGreaterThanOrEqual(0);
      }
      expect((await f.productRow(id)).quantity).toBe(running);
    }
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });
});

describe("sale validation and tampering", () => {
  it("rejects client-supplied prices, costs and totals (unknown fields)", async () => {
    const p = await f.product("TAMP", { quantity: 5, price: "100.00" });
    for (const body of [
      { items: [{ productId: p.id, quantity: 1, unitPrice: "0.01" }] },
      { items: [{ productId: p.id, quantity: 1, unitCost: "0.01" }] },
      { items: [{ productId: p.id, quantity: 1, lineTotal: "0.01" }] },
      { totalAmount: "0.01", items: [{ productId: p.id, quantity: 1 }] },
      { totalCost: "0.01", items: [{ productId: p.id, quantity: 1 }] },
    ]) {
      const res = await f.postSale(body);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
    }
    expect(await f.counts()).toMatchObject({ sales: 0 });
    expect((await f.productRow(p.id)).quantity).toBe(5);
  });

  it.each([
    [{ items: [] }, "items"],
    [{ saleDate: "2026-13-01" }, "saleDate"],
    [{ saleDate: "2999-12-31" }, "saleDate"],
    [{ clientRequestId: "abc" }, "clientRequestId"],
    [{ notes: "x".repeat(1001) }, "notes"],
  ])("rejects %j", async (override, field) => {
    const p = await f.product("V", { quantity: 5 });
    const res = await f.api<ErrorEnvelope>(salesRoute.POST as Handler, "/api/sales", {
      body: { saleDate: "2026-01-16", clientRequestId: randomUUID(), items: [{ productId: p.id, quantity: 1 }], ...override },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.details?.fieldErrors[field]).toBeDefined();
  });

  it.each([0, -1, 2.5, "1e2", null])("rejects quantity %j", async (quantity) => {
    const p = await f.product("Q", { quantity: 5 });
    const res = await f.postSale({ items: [{ productId: p.id, quantity: quantity as number }] });
    expect(res.status).toBe(422);
    expect((await f.productRow(p.id)).quantity).toBe(5);
  });

  it("rejects the same product on two lines", async () => {
    const p = await f.product("DUP", { quantity: 5 });
    const res = await f.postSale({ items: [{ productId: p.id, quantity: 1 }, { productId: p.id, quantity: 1 }] });
    expect(res.status).toBe(422);
    expect((await f.productRow(p.id)).quantity).toBe(5);
  });
});

describe("sale idempotency", () => {
  it("a retried submission is recorded once and stock is decremented once", async () => {
    const p = await f.product("IDEM", { quantity: 10 });
    const body = { clientRequestId: randomUUID(), items: [{ productId: p.id, quantity: 3 }] };
    const first = await f.postSale(body);
    const retries = await Promise.all(Array.from({ length: 4 }, () => f.postSale(body)));
    expect(first.status).toBe(201);
    expect(retries.every((r) => r.status === 200 && r.body.data.replayed && r.body.data.sale.id === first.body.data.sale.id)).toBe(true);
    expect((await f.productRow(p.id)).quantity).toBe(7);
    expect(await f.counts()).toMatchObject({ sales: 1, saleItems: 1 });
  });

  it("simultaneous first submissions of the same request record exactly one sale", async () => {
    const p = await f.product("RACE", { quantity: 10 });
    const input = { saleDate: "2026-01-16", notes: null, clientRequestId: randomUUID(), items: [{ productId: p.id, quantity: 4 }] };
    const results = await Promise.all(Array.from({ length: 6 }, () => createSale(input, f.state.adminId)));
    expect(new Set(results.map((r) => r.sale.id)).size).toBe(1);
    expect((await f.productRow(p.id)).quantity).toBe(6);
  });
});

describe("database integrity rules", () => {
  it("refuses a sale whose header totals do not match its items", async () => {
    const p = await f.product("RAW", { quantity: 5, price: "10.00", cost: "4.00" });
    await expect(
      getDb().$transaction(async (tx) => {
        const sale = await tx.sale.create({
          data: { saleDate: new Date("2026-01-01"), totalAmount: "999.00", totalCost: "4.00", itemCount: 1, clientRequestId: randomUUID() },
        });
        await tx.saleItem.create({
          data: { saleId: sale.id, productId: p.id, productName: "x", productSku: "RAW", quantity: 1, unitPrice: "10.00", unitCost: "4.00", lineTotal: "10.00", costTotal: "4.00" },
        });
        await tx.$executeRaw`UPDATE "Product" SET "quantity" = "quantity" - 1 WHERE "id" = ${p.id}`;
        await tx.stockMovement.create({ data: { productId: p.id, type: "SALE", quantityChange: -1, quantityAfter: 4, saleId: sale.id } });
      }),
    ).rejects.toThrow();
    expect(await f.counts()).toMatchObject({ sales: 0, saleItems: 0 });
    expect((await f.productRow(p.id)).quantity).toBe(5);
  });

  it("a SALE movement must remove stock", async () => {
    const p = await f.product("DIR", { quantity: 5 });
    const res = await f.postSale({ items: [{ productId: p.id, quantity: 1 }] });
    await expect(
      getDb().stockMovement.create({ data: { productId: p.id, type: "SALE", quantityChange: 1, quantityAfter: 5, saleId: res.body.data.sale.id } }),
    ).rejects.toThrow();
  });

  it("recorded sales and items cannot be updated or deleted", async () => {
    const p = await f.product("IMM", { quantity: 5 });
    const id = (await f.postSale({ items: [{ productId: p.id, quantity: 1 }] })).body.data.sale.id;
    await expect(getDb().sale.update({ where: { id }, data: { totalAmount: "0.00" } })).rejects.toThrow();
    await expect(getDb().saleItem.updateMany({ where: { saleId: id }, data: { unitCost: "0.00" } })).rejects.toThrow();
    await expect(getDb().sale.delete({ where: { id } })).rejects.toThrow();
    expect((await getDb().sale.findUniqueOrThrow({ where: { id } })).totalAmount.toFixed(2)).toBe("15.00");
  });
});

describe("sale history", () => {
  function list(query = "") {
    return f.api<Envelope<Page<SaleSummaryDto>>>(salesRoute.GET as Handler, `/api/sales${query}`);
  }

  it("paginates, searches by reference, filters by date and sorts", async () => {
    const p = await f.product("H", { quantity: 100, price: "10.00" });
    for (const [saleDate, quantity] of [["2026-01-01", 1], ["2026-01-05", 5], ["2026-01-05", 2], ["2026-01-09", 3]] as const) {
      expect((await f.postSale({ saleDate, items: [{ productId: p.id, quantity }] })).status).toBe(201);
    }
    const all = await list("?pageSize=2");
    expect(all.body.data).toMatchObject({ total: 4, totalPages: 2 });
    expect(all.body.data.items.map((s) => s.reference)).toEqual(["SAL-000004", "SAL-000003"]);
    expect((await list("?pageSize=2&page=2")).body.data.items.map((s) => s.reference)).toEqual(["SAL-000002", "SAL-000001"]);
    expect((await list("?q=sal-2")).body.data.items.map((s) => s.reference)).toEqual(["SAL-000002"]);
    expect((await list("?q=PUR-000002")).body.data.total).toBe(0);
    expect((await list("?from=2026-01-05&to=2026-01-05")).body.data.items.map((s) => s.reference)).toEqual(["SAL-000003", "SAL-000002"]);
    expect((await list("?sort=total")).body.data.items.map((s) => s.totalAmount)).toEqual(["50.00", "30.00", "20.00", "10.00"]);
    expect((await list("?sort=oldest")).body.data.items[0]?.reference).toBe("SAL-000001");
  });

  it("detail returns only that sale's items; unknown ids are 404", async () => {
    const a = await f.product("DA", { quantity: 5 });
    const b = await f.product("DB", { quantity: 5 });
    const first = (await f.postSale({ items: [{ productId: a.id, quantity: 1 }] })).body.data.sale;
    await f.postSale({ items: [{ productId: b.id, quantity: 2 }] });
    const detail = await f.api<Envelope<SaleDetailDto>>(saleItemRoute.GET as Handler, `/api/sales/${first.id}`, { params: { id: first.id } });
    expect(detail.body.data.items.map((i) => i.productSku)).toEqual(["DA"]);
    const missing = await f.api<ErrorEnvelope>(saleItemRoute.GET as Handler, "/api/sales/cnonexistentsale000000000", {
      params: { id: "cnonexistentsale000000000" },
    });
    expect(missing.status).toBe(404);
  });
});
