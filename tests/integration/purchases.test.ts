import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import * as purchaseItemRoute from "@/app/api/purchases/[id]/route";
import * as purchasesRoute from "@/app/api/purchases/route";
import { businessToday } from "@/lib/dates";
import { getDb } from "@/server/db";
import { setProductActive, updateProduct } from "@/server/inventory/products";
import { setSupplierActive } from "@/server/inventory/suppliers";
import { findLedgerDiscrepancies } from "@/server/inventory/stock";
import type { Page } from "@/server/pagination";
import { createPurchase, type PurchaseDetailDto, type PurchaseSummaryDto } from "@/server/transactions/purchases";
import type { Envelope, ErrorEnvelope, Handler } from "./inventory-api";
import { transactionFixtures } from "./transactions-fixtures";

const f = transactionFixtures();

beforeEach(f.setUp);

describe("creating a purchase", () => {
  it("records one item: stock up, cost price updated, snapshot stored, PURCHASE movement linked", async () => {
    const p = await f.product("COKE", { quantity: 20, cost: "100.00", price: "150.00", name: "Coke 500ml" });
    const supplierId = await f.supplier();

    const res = await f.postPurchase({ supplierId, items: [{ productId: p.id, quantity: 10, unitCost: "110" }], notes: "  Weekly delivery " });
    expect(res.status).toBe(201);
    const purchase = res.body.data.purchase;
    expect(res.body.data.replayed).toBe(false);
    expect(purchase).toMatchObject({
      reference: "PUR-000001",
      supplierId,
      supplierName: "Acme Wholesale",
      purchaseDate: "2026-01-15",
      itemCount: 1,
      totalAmount: "1100.00",
      notes: "Weekly delivery",
      createdBy: "admin@ministock.test",
    });
    expect(purchase.items).toEqual([
      {
        id: expect.any(String),
        productId: p.id,
        productName: "Coke 500ml",
        productSku: "COKE",
        quantity: 10,
        unitCost: "110.00",
        lineTotal: "1100.00",
      },
    ]);

    const row = await f.productRow(p.id);
    expect(row.quantity).toBe(30);
    expect(row.costPrice.toFixed(2)).toBe("110.00");
    expect(row.sellingPrice.toFixed(2)).toBe("150.00"); // selling price untouched

    const movements = await getDb().stockMovement.findMany({ where: { productId: p.id }, orderBy: { sequence: "asc" } });
    expect(movements.map((m) => [m.type, m.quantityChange, m.quantityAfter, m.purchaseId])).toEqual([
      ["OPENING", 20, 20, null],
      ["PURCHASE", 10, 30, purchase.id],
    ]);
    expect(movements[1]).toMatchObject({ createdById: f.state.adminId, saleId: null, reason: null });
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("records multiple items with exact decimal totals and one movement per item", async () => {
    const a = await f.product("A", { quantity: 0 });
    const b = await f.product("B", { quantity: 5 });
    const c = await f.product("C", { quantity: 1 });

    const res = await f.postPurchase({
      supplierId: null,
      items: [
        { productId: a.id, quantity: 3, unitCost: "0.10" }, // 0.30, not 0.30000000000000004
        { productId: b.id, quantity: 7, unitCost: "19.99" }, // 139.93
        { productId: c.id, quantity: 1000, unitCost: "1234567.89" }, // 1234567890.00
      ],
    });
    expect(res.status).toBe(201);
    const purchase = res.body.data.purchase;
    expect(purchase.totalAmount).toBe("1234568030.23");
    expect(purchase.supplierName).toBeNull();
    expect(Object.fromEntries(purchase.items.map((i) => [i.productSku, i.lineTotal]))).toEqual({
      A: "0.30",
      B: "139.93",
      C: "1234567890.00",
    });

    expect((await f.productRow(a.id)).quantity).toBe(3);
    expect((await f.productRow(b.id)).quantity).toBe(12);
    expect((await f.productRow(c.id)).quantity).toBe(1001);
    const movements = await getDb().stockMovement.findMany({ where: { purchaseId: purchase.id } });
    expect(movements).toHaveLength(3);
    expect(movements.every((m) => m.type === "PURCHASE")).toBe(true);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("keeps the item cost snapshot when the product cost price changes later", async () => {
    const p = await f.product("SNAP", { cost: "100.00", name: "Original name" });
    const res = await f.postPurchase({ items: [{ productId: p.id, quantity: 2, unitCost: "110.00" }] });
    const id = res.body.data.purchase.id;

    await updateProduct(p.id, { description: undefined, costPrice: "999.00", name: "Renamed product" });
    await f.postPurchase({ items: [{ productId: p.id, quantity: 1, unitCost: "120.00" }] });

    const detail = await f.api<Envelope<PurchaseDetailDto>>(purchaseItemRoute.GET as Handler, `/api/purchases/${id}`, { params: { id } });
    expect(detail.body.data.items[0]).toMatchObject({ productName: "Original name", unitCost: "110.00", lineTotal: "220.00" });
    expect(detail.body.data.totalAmount).toBe("220.00");
    expect((await f.productRow(p.id)).costPrice.toFixed(2)).toBe("120.00");
  });

  it("assigns increasing references", async () => {
    const p = await f.product("REF");
    const first = await f.postPurchase({ items: [{ productId: p.id, quantity: 1, unitCost: "1" }] });
    const second = await f.postPurchase({ items: [{ productId: p.id, quantity: 1, unitCost: "1" }] });
    expect([first.body.data.purchase.reference, second.body.data.purchase.reference]).toEqual(["PUR-000001", "PUR-000002"]);
  });
});

describe("purchase validation", () => {
  it("rejects an unknown supplier and an archived supplier, leaving nothing behind", async () => {
    const p = await f.product("V1", { quantity: 4 });
    const unknown = await f.postPurchase({ supplierId: "cnonexistentsupplier00000", items: [{ productId: p.id, quantity: 1, unitCost: "1" }] });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe("SUPPLIER_NOT_FOUND");

    const archived = await f.supplier("Old Supplier");
    await setSupplierActive(archived, false);
    const inactive = await f.postPurchase({ supplierId: archived, items: [{ productId: p.id, quantity: 1, unitCost: "1" }] });
    expect(inactive.status).toBe(422);
    expect(inactive.body.error.code).toBe("SUPPLIER_INACTIVE");

    expect(await f.counts()).toMatchObject({ purchases: 0, purchaseItems: 0, movements: 1 });
    expect((await f.productRow(p.id)).quantity).toBe(4);
  });

  it("rejects an unknown product and an archived product, naming the line", async () => {
    const p = await f.product("V2");
    const unknown = await f.postPurchase({
      items: [
        { productId: p.id, quantity: 1, unitCost: "1" },
        { productId: "cnonexistentproduct000000", quantity: 1, unitCost: "1" },
      ],
    });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe("PRODUCT_NOT_FOUND");
    expect(unknown.body.error.details?.fieldErrors).toHaveProperty(["items.1.productId"]);

    const archived = await f.product("V3");
    await setProductActive(archived.id, false);
    const inactive = await f.postPurchase({ items: [{ productId: archived.id, quantity: 1, unitCost: "1" }] });
    expect(inactive.status).toBe(422);
    expect(inactive.body.error.code).toBe("PRODUCT_ARCHIVED");
  });

  it.each([
    [{ quantity: 0, unitCost: "1" }, "items"],
    [{ quantity: -2, unitCost: "1" }, "items"],
    [{ quantity: 1.5, unitCost: "1" }, "items"],
    [{ quantity: "abc", unitCost: "1" }, "items"],
    [{ quantity: 1, unitCost: "-1" }, "items"],
    [{ quantity: 1, unitCost: "1.234" }, "items"],
    [{ quantity: 1, unitCost: 0.1 + 0.2 }, "items"],
  ])("rejects line %j", async (line, field) => {
    const p = await f.product("V4", { quantity: 2 });
    const res = await f.postPurchase({ items: [{ productId: p.id, ...line }] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details?.fieldErrors[field]).toBeDefined();
    expect((await f.productRow(p.id)).quantity).toBe(2);
    expect(await f.counts()).toMatchObject({ purchases: 0 });
  });

  it.each([
    [{ purchaseDate: "2026-02-30" }, "purchaseDate"],
    [{ purchaseDate: "15/01/2026" }, "purchaseDate"],
    [{ purchaseDate: "2999-01-01" }, "purchaseDate"],
    [{ purchaseDate: "" }, "purchaseDate"],
    [{ items: [] }, "items"],
    [{ clientRequestId: "not-a-uuid" }, "clientRequestId"],
    [{ clientRequestId: undefined }, "clientRequestId"],
  ])("rejects %j", async (override, field) => {
    const p = await f.product("V5");
    const res = await f.api<ErrorEnvelope>(purchasesRoute.POST as Handler, "/api/purchases", {
      body: { purchaseDate: "2026-01-15", items: [{ productId: p.id, quantity: 1, unitCost: "1" }], clientRequestId: randomUUID(), ...override },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.details?.fieldErrors[field]).toBeDefined();
  });

  it("accepts today's business date", async () => {
    const p = await f.product("TODAY");
    const res = await f.postPurchase({ purchaseDate: businessToday(), items: [{ productId: p.id, quantity: 1, unitCost: "1" }] });
    expect(res.status).toBe(201);
  });

  it("rejects the same product on two lines instead of merging silently", async () => {
    const p = await f.product("DUP");
    const res = await f.postPurchase({
      items: [
        { productId: p.id, quantity: 1, unitCost: "1" },
        { productId: p.id, quantity: 2, unitCost: "1" },
      ],
    });
    expect(res.status).toBe(422);
    expect(await f.counts()).toMatchObject({ purchases: 0 });
  });

  it("ignores no client-supplied totals: unknown fields are rejected", async () => {
    const p = await f.product("TOT");
    const withTotal = await f.postPurchase({ totalAmount: "1.00", items: [{ productId: p.id, quantity: 5, unitCost: "10" }] });
    expect(withTotal.status).toBe(422);
    const withLineTotal = await f.api<ErrorEnvelope>(purchasesRoute.POST as Handler, "/api/purchases", {
      body: {
        purchaseDate: "2026-01-15",
        clientRequestId: randomUUID(),
        items: [{ productId: p.id, quantity: 5, unitCost: "10", lineTotal: "1.00" }],
      },
    });
    expect(withLineTotal.status).toBe(422);
    expect(await f.counts()).toMatchObject({ purchases: 0 });
  });

  it("rejects a total larger than the system can record", async () => {
    const p = await f.product("BIG");
    const res = await f.postPurchase({ items: [{ productId: p.id, quantity: 1_000_000_000, unitCost: "9999999999.99" }] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("AMOUNT_TOO_LARGE");
  });
});

describe("purchase atomicity and idempotency", () => {
  it("a failing line rolls back every earlier line: no purchase, no items, no stock change", async () => {
    // Products are changed in ascending id order: archive the one processed LAST,
    // so the first product's stock and cost were already updated when it fails.
    const x = await f.product("X1", { quantity: 5, cost: "10.00" });
    const y = await f.product("Y1", { quantity: 5, cost: "10.00" });
    const [ok, archived] = [x, y].sort((m, n) => (m.id < n.id ? -1 : 1)) as [typeof x, typeof y];
    await setProductActive(archived.id, false);
    const res = await f.postPurchase({
      items: [
        { productId: archived.id, quantity: 3, unitCost: "50" },
        { productId: ok.id, quantity: 3, unitCost: "50" },
      ],
    });
    expect(res.status).toBe(422);
    expect(res.body.error.details?.fieldErrors).toHaveProperty(["items.0.productId"]);
    expect(await f.counts()).toMatchObject({ purchases: 0, purchaseItems: 0, movements: 2 });
    const okRow = await f.productRow(ok.id);
    expect(okRow.quantity).toBe(5);
    expect(okRow.costPrice.toFixed(2)).toBe("10.00");
  });

  it("a retried submission (same clientRequestId) is recorded once", async () => {
    const p = await f.product("IDEM", { quantity: 1 });
    const key = randomUUID();
    const body = { clientRequestId: key, items: [{ productId: p.id, quantity: 4, unitCost: "2.50" }] };
    const first = await f.postPurchase(body);
    const retry = await f.postPurchase(body);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.data).toMatchObject({ replayed: true, purchase: { id: first.body.data.purchase.id } });

    const concurrent = await Promise.all(Array.from({ length: 5 }, () => f.postPurchase(body)));
    expect(concurrent.every((r) => r.status === 200 && r.body.data.replayed)).toBe(true);
    expect((await f.productRow(p.id)).quantity).toBe(5);
    expect(await f.counts()).toMatchObject({ purchases: 1, purchaseItems: 1 });
  });

  it("simultaneous first submissions of the same request record exactly one purchase", async () => {
    const p = await f.product("RACE", { quantity: 0 });
    const input = { supplierId: null, purchaseDate: "2026-01-15", notes: null, clientRequestId: randomUUID(), items: [{ productId: p.id, quantity: 2, unitCost: "3.00" }] };
    const results = await Promise.all(Array.from({ length: 6 }, () => createPurchase(input, f.state.adminId)));
    expect(new Set(results.map((r) => r.purchase.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect((await f.productRow(p.id)).quantity).toBe(2);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("concurrent purchases of the same products lose no stock and keep the ledger ordered", async () => {
    const a = await f.product("CA", { quantity: 0 });
    const b = await f.product("CB", { quantity: 0 });
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        f.postPurchase({
          // Alternate line order: locking in id order must prevent deadlocks.
          items: i % 2 === 0
            ? [{ productId: a.id, quantity: 1, unitCost: "1" }, { productId: b.id, quantity: 2, unitCost: "1" }]
            : [{ productId: b.id, quantity: 2, unitCost: "1" }, { productId: a.id, quantity: 1, unitCost: "1" }],
        }),
      ),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect((await f.productRow(a.id)).quantity).toBe(10);
    expect((await f.productRow(b.id)).quantity).toBe(20);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });
});

describe("database integrity rules", () => {
  it("refuses a purchase stored without its stock movements", async () => {
    const p = await f.product("RAW");
    await expect(
      getDb().$transaction(async (tx) => {
        const purchase = await tx.purchase.create({
          data: { purchaseDate: new Date("2026-01-01"), totalAmount: "5.00", itemCount: 1, clientRequestId: randomUUID() },
        });
        await tx.purchaseItem.create({
          data: { purchaseId: purchase.id, productId: p.id, productName: "x", productSku: "RAW", quantity: 1, unitCost: "5.00", lineTotal: "5.00" },
        });
      }),
    ).rejects.toThrow();
    expect(await f.counts()).toMatchObject({ purchases: 0, purchaseItems: 0 });
  });

  it("refuses a line total that is not quantity × unit cost", async () => {
    const p = await f.product("RAW2");
    await expect(
      getDb().$transaction(async (tx) => {
        const purchase = await tx.purchase.create({
          data: { purchaseDate: new Date("2026-01-01"), totalAmount: "1.00", itemCount: 1, clientRequestId: randomUUID() },
        });
        await tx.purchaseItem.create({
          data: { purchaseId: purchase.id, productId: p.id, productName: "x", productSku: "RAW2", quantity: 2, unitCost: "5.00", lineTotal: "1.00" },
        });
      }),
    ).rejects.toThrow();
  });

  it("recorded purchases and items cannot be updated or deleted", async () => {
    const p = await f.product("IMM");
    const res = await f.postPurchase({ items: [{ productId: p.id, quantity: 1, unitCost: "1" }] });
    const id = res.body.data.purchase.id;
    await expect(getDb().purchase.update({ where: { id }, data: { notes: "tampered" } })).rejects.toThrow();
    await expect(getDb().purchaseItem.updateMany({ where: { purchaseId: id }, data: { unitCost: "0.01" } })).rejects.toThrow();
    await expect(getDb().purchaseItem.deleteMany({ where: { purchaseId: id } })).rejects.toThrow();
    await expect(getDb().purchase.delete({ where: { id } })).rejects.toThrow();
    await expect(getDb().stockMovement.deleteMany({ where: { purchaseId: id } })).rejects.toThrow();
    expect((await f.productRow(p.id)).quantity).toBe(1);
  });

  it("a PURCHASE movement must reference a purchase", async () => {
    const p = await f.product("LINK");
    await expect(
      getDb().stockMovement.create({ data: { productId: p.id, type: "PURCHASE", quantityChange: 1, quantityAfter: 1 } }),
    ).rejects.toThrow();
  });
});

describe("purchase history", () => {
  async function seedHistory() {
    const p = await f.product("H");
    const s1 = await f.supplier("Alpha");
    const s2 = await f.supplier("Beta");
    const make = (purchaseDate: string, supplierId: string | null, unitCost: string) =>
      f.postPurchase({ purchaseDate, supplierId, items: [{ productId: p.id, quantity: 1, unitCost }] });
    await make("2026-01-01", s1, "5"); // PUR-000001
    await make("2026-01-10", s2, "50"); // PUR-000002
    await make("2026-01-20", s1, "20"); // PUR-000003
    await make("2026-01-20", null, "1"); // PUR-000004
    return { s1, s2 };
  }

  function list(query = "") {
    return f.api<Envelope<Page<PurchaseSummaryDto>>>(purchasesRoute.GET as Handler, `/api/purchases${query}`);
  }

  it("lists newest first with pagination", async () => {
    await seedHistory();
    const page1 = await list("?pageSize=3");
    expect(page1.status).toBe(200);
    expect(page1.body.data).toMatchObject({ total: 4, totalPages: 2, page: 1 });
    expect(page1.body.data.items.map((p) => p.reference)).toEqual(["PUR-000004", "PUR-000003", "PUR-000002"]);
    const page2 = await list("?pageSize=3&page=2");
    expect(page2.body.data.items.map((p) => p.reference)).toEqual(["PUR-000001"]);
  });

  it("searches by reference, filters by date range and supplier, sorts by total", async () => {
    const { s1 } = await seedHistory();
    expect((await list("?q=PUR-000002")).body.data.items.map((p) => p.reference)).toEqual(["PUR-000002"]);
    expect((await list("?q=3")).body.data.items.map((p) => p.reference)).toEqual(["PUR-000003"]);
    expect((await list("?q=SAL-000001")).body.data.total).toBe(0);
    expect((await list("?q=hello")).body.data.total).toBe(0);
    expect((await list("?from=2026-01-10&to=2026-01-19")).body.data.items.map((p) => p.reference)).toEqual(["PUR-000002"]);
    expect((await list("?from=2026-01-20")).body.data.total).toBe(2);
    expect((await list(`?supplierId=${s1}&sort=oldest`)).body.data.items.map((p) => p.reference)).toEqual(["PUR-000001", "PUR-000003"]);
    expect((await list("?sort=total")).body.data.items.map((p) => p.totalAmount)).toEqual(["50.00", "20.00", "5.00", "1.00"]);
    // Malformed filters fall back to defaults rather than erroring.
    expect((await list("?from=garbage&sort=nope")).body.data.total).toBe(4);
  });

  it("the detail endpoint returns only that purchase's items, and 404 otherwise", async () => {
    const a = await f.product("DA");
    const b = await f.product("DB");
    const first = await f.postPurchase({ items: [{ productId: a.id, quantity: 1, unitCost: "1" }] });
    await f.postPurchase({ items: [{ productId: b.id, quantity: 9, unitCost: "9" }] });
    const id = first.body.data.purchase.id;

    const detail = await f.api<Envelope<PurchaseDetailDto>>(purchaseItemRoute.GET as Handler, `/api/purchases/${id}`, { params: { id } });
    expect(detail.body.data.items.map((i) => i.productSku)).toEqual(["DA"]);

    for (const missing of ["cnonexistentpurchase00000", "../etc", "x"]) {
      const res = await f.api<ErrorEnvelope>(purchaseItemRoute.GET as Handler, `/api/purchases/${missing}`, { params: { id: missing } });
      expect(res.status).toBe(404);
    }
  });
});
