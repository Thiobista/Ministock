import { randomUUID } from "node:crypto";
import * as purchasesRoute from "@/app/api/purchases/route";
import * as salesRoute from "@/app/api/sales/route";
import { getDb } from "@/server/db";
import { createProduct, type ProductDto } from "@/server/inventory/products";
import type { PurchaseResult } from "@/server/transactions/purchases";
import type { SaleResult } from "@/server/transactions/sales";
import { createAdmin, resetDatabase, signInAsAdmin } from "./helpers";
import { type ApiCallResult, type Envelope, type ErrorEnvelope, type Handler, makeApi } from "./inventory-api";

/** Shared setup for purchase/sale integration tests: admin session, one category, helpers. */
export function transactionFixtures() {
  const state = { cookie: "", adminId: "", categoryId: "" };
  const api = makeApi(() => state.cookie);

  async function setUp(): Promise<void> {
    await resetDatabase();
    state.adminId = (await createAdmin()).id;
    state.cookie = await signInAsAdmin();
    state.categoryId = (await getDb().category.create({ data: { name: "General" } })).id;
  }

  function product(sku: string, options: { quantity?: number; cost?: string; price?: string; name?: string } = {}): Promise<ProductDto> {
    return createProduct(
      {
        name: options.name ?? `Product ${sku}`,
        sku,
        description: null,
        categoryId: state.categoryId,
        costPrice: options.cost ?? "10.00",
        sellingPrice: options.price ?? "15.00",
        minStockLevel: 0,
        openingQuantity: options.quantity ?? 0,
      },
      state.adminId,
    );
  }

  async function supplier(name = "Acme Wholesale"): Promise<string> {
    return (await getDb().supplier.create({ data: { name } })).id;
  }

  type PurchaseBody = {
    supplierId?: string | null;
    purchaseDate?: string;
    notes?: string;
    items: { productId: string; quantity: number | string; unitCost: string | number }[];
    clientRequestId?: string;
    [extra: string]: unknown;
  };

  function postPurchase(body: PurchaseBody, options: { noAuth?: boolean; origin?: string | null } = {}) {
    return api<Envelope<PurchaseResult> & ErrorEnvelope>(purchasesRoute.POST as Handler, "/api/purchases", {
      body: { purchaseDate: "2026-01-15", clientRequestId: randomUUID(), ...body },
      ...options,
    });
  }

  type SaleBody = {
    saleDate?: string;
    notes?: string;
    items: { productId: string; quantity: number | string; [extra: string]: unknown }[];
    clientRequestId?: string;
    [extra: string]: unknown;
  };

  function postSale(body: SaleBody, options: { noAuth?: boolean; origin?: string | null } = {}) {
    return api<Envelope<SaleResult> & ErrorEnvelope>(salesRoute.POST as Handler, "/api/sales", {
      body: { saleDate: "2026-01-16", clientRequestId: randomUUID(), ...body },
      ...options,
    });
  }

  async function productRow(id: string) {
    return getDb().product.findUniqueOrThrow({ where: { id } });
  }

  async function counts() {
    const db = getDb();
    const [purchases, purchaseItems, sales, saleItems, movements] = await Promise.all([
      db.purchase.count(),
      db.purchaseItem.count(),
      db.sale.count(),
      db.saleItem.count(),
      db.stockMovement.count(),
    ]);
    return { purchases, purchaseItems, sales, saleItems, movements };
  }

  return { state, api, setUp, product, supplier, postPurchase, postSale, productRow, counts };
}

export type { ApiCallResult };
