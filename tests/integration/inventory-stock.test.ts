import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import * as productMovements from "@/app/api/products/[id]/stock-movements/route";
import * as movementItem from "@/app/api/stock-movements/[id]/route";
import * as movements from "@/app/api/stock-movements/route";
import { getDb } from "@/server/db";
import { createProduct, type ProductDto } from "@/server/inventory/products";
import { adjustStock, type AdjustmentResult, findLedgerDiscrepancies, type StockMovementDto } from "@/server/inventory/stock";
import type { Page } from "@/server/pagination";
import { createAdmin, resetDatabase, signInAsAdmin } from "./helpers";
import { type Envelope, type ErrorEnvelope, type Handler, makeApi } from "./inventory-api";

let cookie = "";
const api = makeApi(() => cookie);
let adminId = "";
let categoryId = "";

beforeEach(async () => {
  await resetDatabase();
  adminId = (await createAdmin()).id;
  cookie = await signInAsAdmin();
  categoryId = (await getDb().category.create({ data: { name: "Drinks" } })).id;
});

function newProduct(openingQuantity: number, sku = "COKE-500"): Promise<ProductDto> {
  return createProduct(
    { name: "Coke", sku, description: null, categoryId, costPrice: "25.00", sellingPrice: "35.00", minStockLevel: 5, openingQuantity },
    adminId,
  );
}

function adjust(productId: string, quantityChange: number, reason = "Stock count correction", clientRequestId?: string) {
  return api<Envelope<AdjustmentResult> & ErrorEnvelope>(productMovements.POST as Handler, `/api/products/${productId}/stock-movements`, {
    body: { quantityChange, reason, ...(clientRequestId ? { clientRequestId } : {}) },
    params: { id: productId },
  });
}

async function quantityOf(productId: string) {
  return (await getDb().product.findUniqueOrThrow({ where: { id: productId } })).quantity;
}

describe("opening stock", () => {
  it("records an OPENING movement equal to the opening quantity, attributed to the admin", async () => {
    const p = await newProduct(50);
    const rows = await getDb().stockMovement.findMany({ where: { productId: p.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: "OPENING", quantityChange: 50, quantityAfter: 50, createdById: adminId, reason: null });
  });

  it("zero opening stock still has a complete audit trail (OPENING 0 → 0)", async () => {
    const p = await newProduct(0);
    const rows = await getDb().stockMovement.findMany({ where: { productId: p.id } });
    expect(rows).toMatchObject([{ type: "OPENING", quantityChange: 0, quantityAfter: 0 }]);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("is atomic: if the movement cannot be stored, the product is not created either", async () => {
    // A non-existent actor makes the movement insert fail (foreign key) after the product insert.
    await expect(
      createProduct(
        { name: "Ghost", sku: "GHOST-1", description: null, categoryId, costPrice: "1.00", sellingPrice: "1.00", minStockLevel: 0, openingQuantity: 5 },
        "cnonexistentuser000000000",
      ),
    ).rejects.toThrow();
    expect(await getDb().product.count({ where: { sku: "GHOST-1" } })).toBe(0);
    expect(await getDb().stockMovement.count()).toBe(0);
  });

  it("only one OPENING movement can exist per product (database rule)", async () => {
    const p = await newProduct(5);
    await expect(
      getDb().stockMovement.create({ data: { productId: p.id, type: "OPENING", quantityChange: 5, quantityAfter: 5 } }),
    ).rejects.toThrow();
  });
});

describe("stock adjustments", () => {
  it("applies a positive and a negative adjustment with correct quantityAfter", async () => {
    const p = await newProduct(10);
    const up = await adjust(p.id, 7, "Supplier delivered extra units");
    expect(up.status).toBe(201);
    expect(up.body.data.movement).toMatchObject({ type: "ADJUSTMENT", quantityChange: 7, quantityAfter: 17, reason: "Supplier delivered extra units" });

    const down = await adjust(p.id, -4, "Damaged bottles");
    expect(down.body.data.movement).toMatchObject({ quantityChange: -4, quantityAfter: 13 });
    expect(await quantityOf(p.id)).toBe(13);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("can bring stock exactly to zero but never below (422) and leaves nothing behind", async () => {
    const p = await newProduct(3);
    const tooMuch = await adjust(p.id, -4);
    expect(tooMuch.status).toBe(422);
    expect(tooMuch.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(await quantityOf(p.id)).toBe(3);
    expect(await getDb().stockMovement.count({ where: { productId: p.id } })).toBe(1);

    expect((await adjust(p.id, -3)).body.data.movement.quantityAfter).toBe(0);
  });

  it.each([
    [{ quantityChange: 0, reason: "Nothing" }, "quantityChange"],
    [{ quantityChange: 1.5, reason: "Half" }, "quantityChange"],
    [{ quantityChange: 5 }, "reason"],
    [{ quantityChange: 5, reason: "  " }, "reason"],
    [{ quantityChange: 5, reason: "x".repeat(501) }, "reason"],
  ])("validates %j", async (body, field) => {
    const p = await newProduct(10);
    const res = await api<ErrorEnvelope>(productMovements.POST as Handler, `/api/products/${p.id}/stock-movements`, { body, params: { id: p.id } });
    expect(res.status).toBe(422);
    expect(res.body.error.details?.fieldErrors[field]).toBeDefined();
    expect(await quantityOf(p.id)).toBe(10);
  });

  it("rolls back the quantity change if the movement insert fails", async () => {
    const p = await newProduct(10);
    // Bypass API validation: a blank reason passes the UPDATE but violates the
    // movement CHECK constraint, so the transaction must roll back as a whole.
    await expect(adjustStock(p.id, { quantityChange: 5, reason: "   " }, adminId)).rejects.toThrow();
    expect(await quantityOf(p.id)).toBe(10);
    expect(await getDb().stockMovement.count({ where: { productId: p.id } })).toBe(1);
  });

  it("returns 404 for an unknown product", async () => {
    const res = await adjust("cnonexistentproduct000000", 1);
    expect(res.status).toBe(404);
  });

  it("applies a retried request (same clientRequestId) only once", async () => {
    const p = await newProduct(10);
    const key = randomUUID();
    const first = await adjust(p.id, -2, "Breakage", key);
    const retry = await adjust(p.id, -2, "Breakage", key);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.data).toMatchObject({ replayed: true, movement: { id: first.body.data.movement.id } });
    expect(await quantityOf(p.id)).toBe(8);

    // Five concurrent retries of an already-applied request change nothing.
    const concurrent = await Promise.all(Array.from({ length: 5 }, () => adjust(p.id, -2, "Breakage", key)));
    expect(concurrent.every((r) => r.body.data.replayed === true)).toBe(true);
    expect(await quantityOf(p.id)).toBe(8);
  });

  it("refuses to reuse a request id for a different product", async () => {
    const a = await newProduct(10, "A-1");
    const b = await newProduct(10, "B-1");
    const key = randomUUID();
    await adjust(a.id, 1, "Count", key);
    const res = await adjust(b.id, 1, "Count", key);
    expect(res.status).toBe(409);
    expect(await quantityOf(b.id)).toBe(10);
  });
});

describe("concurrency", () => {
  it("parallel removals never oversell: exactly the available units succeed", async () => {
    const p = await newProduct(10);
    const results = await Promise.all(Array.from({ length: 25 }, (_, i) => adjust(p.id, -1, `Parallel removal ${i}`)));
    const ok = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status === 422);
    expect(ok).toHaveLength(10);
    expect(rejected).toHaveLength(15);
    expect(await quantityOf(p.id)).toBe(0);
    // Each successful movement saw a distinct, consecutive quantityAfter.
    expect(ok.map((r) => r.body.data.movement.quantityAfter).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });

  it("mixed parallel adjustments lose no updates and keep the ledger reconciled", async () => {
    const p = await newProduct(20);
    const deltas = [5, -3, 8, -7, 2, -10, 4, -1, 6, -9, 3, -2, 7, -4, 1, -6];
    const results = await Promise.all(deltas.map((d, i) => adjust(p.id, d, `Mixed ${i}`)));
    const applied = results
      .filter((r) => r.status === 201)
      .reduce((sum, r) => sum + r.body.data.movement.quantityChange, 0);
    expect(results.every((r) => r.status === 201 || r.status === 422)).toBe(true);
    expect(await quantityOf(p.id)).toBe(20 + applied);

    // Replaying the ledger in sequence order reproduces every quantityAfter.
    const ledger = await getDb().stockMovement.findMany({ where: { productId: p.id }, orderBy: { sequence: "asc" } });
    let running = 0;
    for (const m of ledger) {
      running += m.quantityChange;
      expect(m.quantityAfter).toBe(running);
      expect(running).toBeGreaterThanOrEqual(0);
    }
    expect(running).toBe(await quantityOf(p.id));
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });
});

describe("movement history", () => {
  it("is immutable: the database rejects UPDATE and DELETE", async () => {
    const p = await newProduct(10);
    const m = await getDb().stockMovement.findFirstOrThrow({ where: { productId: p.id } });
    await expect(getDb().stockMovement.update({ where: { id: m.id }, data: { quantityChange: 99 } })).rejects.toThrow();
    await expect(getDb().stockMovement.delete({ where: { id: m.id } })).rejects.toThrow();
    await expect(getDb().$executeRaw`UPDATE "StockMovement" SET "reason" = 'tampered'`).rejects.toThrow();
    expect(await getDb().stockMovement.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ quantityChange: 10 });
  });

  it("has no mutation endpoints", () => {
    for (const mod of [movements, movementItem]) {
      expect(Object.keys(mod).filter((k) => ["POST", "PUT", "PATCH", "DELETE"].includes(k))).toEqual([]);
    }
  });

  it("lists a product's movements newest first, with detail lookup and type filter", async () => {
    const p = await newProduct(10);
    await adjust(p.id, -2, "Breakage");
    await adjust(p.id, 5, "Recount");

    const history = await api<Envelope<Page<StockMovementDto>>>(productMovements.GET as Handler, `/api/products/${p.id}/stock-movements`, {
      params: { id: p.id },
    });
    expect(history.body.data.items.map((m) => [m.type, m.quantityChange, m.quantityAfter])).toEqual([
      ["ADJUSTMENT", 5, 13],
      ["ADJUSTMENT", -2, 8],
      ["OPENING", 10, 10],
    ]);
    expect(history.body.data.items[0]).toMatchObject({ productSku: "COKE-500", createdBy: "admin@ministock.test" });

    const onlyAdjustments = await api<Envelope<Page<StockMovementDto>>>(movements.GET as Handler, `/api/stock-movements?type=ADJUSTMENT&productId=${p.id}`);
    expect(onlyAdjustments.body.data.total).toBe(2);

    const id = history.body.data.items[1]?.id ?? "";
    const detail = await api<Envelope<StockMovementDto>>(movementItem.GET as Handler, `/api/stock-movements/${id}`, { params: { id } });
    expect(detail.body.data).toMatchObject({ reason: "Breakage", quantityChange: -2 });
  });
});
