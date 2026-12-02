import { beforeEach, describe, expect, it } from "vitest";
import * as categoryStatus from "@/app/api/categories/[id]/status/route";
import * as productItem from "@/app/api/products/[id]/route";
import * as productMovements from "@/app/api/products/[id]/stock-movements/route";
import * as productStatus from "@/app/api/products/[id]/status/route";
import * as products from "@/app/api/products/route";
import { getDb } from "@/server/db";
import type { ProductDto } from "@/server/inventory/products";
import type { Page } from "@/server/pagination";
import { createAdmin, resetDatabase, signInAsAdmin } from "./helpers";
import { type Envelope, type ErrorEnvelope, type Handler, makeApi } from "./inventory-api";

let cookie = "";
const api = makeApi(() => cookie);
let drinks = "";
let snacks = "";

beforeEach(async () => {
  await resetDatabase();
  await createAdmin();
  cookie = await signInAsAdmin();
  drinks = (await getDb().category.create({ data: { name: "Drinks" } })).id;
  snacks = (await getDb().category.create({ data: { name: "Snacks" } })).id;
});

const valid = () => ({
  name: "Coca-Cola 500ml",
  sku: " coke-500 ",
  categoryId: drinks,
  costPrice: "25",
  sellingPrice: "35.50",
  minStockLevel: 10,
  openingQuantity: 50,
});

async function create(body: Record<string, unknown> = valid()) {
  return api<Envelope<ProductDto> & ErrorEnvelope>(products.POST as Handler, "/api/products", { body });
}

describe("product creation", () => {
  it("creates a product, normalizes the SKU and stores exact prices", async () => {
    const res = await create();
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: "Coca-Cola 500ml",
      sku: "COKE-500",
      categoryName: "Drinks",
      costPrice: "25.00",
      sellingPrice: "35.50",
      quantity: 50,
      minStockLevel: 10,
      stockStatus: "in",
      isActive: true,
    });
  });

  it("rejects a duplicate SKU regardless of case (409) and creates nothing", async () => {
    await create();
    const res = await create({ ...valid(), sku: "Coke-500", name: "Other" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SKU_TAKEN");
    expect(await getDb().product.count()).toBe(1);
    expect(await getDb().stockMovement.count()).toBe(1);
  });

  it.each([
    [{ costPrice: "-1" }, "costPrice"],
    [{ sellingPrice: -0.5 }, "sellingPrice"],
    [{ costPrice: "1.234" }, "costPrice"],
    [{ costPrice: 0.1 + 0.2 }, "costPrice"], // binary float artefact is rejected, not rounded
    [{ costPrice: "12345678901" }, "costPrice"],
    [{ costPrice: "" }, "costPrice"],
    [{ openingQuantity: -1 }, "openingQuantity"],
    [{ openingQuantity: 1.5 }, "openingQuantity"],
    [{ openingQuantity: "ten" }, "openingQuantity"],
    [{ minStockLevel: -3 }, "minStockLevel"],
    [{ sku: "bad sku!" }, "sku"],
    [{ sku: "   " }, "sku"],
    [{ name: "" }, "name"],
    [{ categoryId: "not-an-id" }, "categoryId"],
  ])("rejects invalid input %j", async (patch, field) => {
    const res = await create({ ...valid(), ...patch });
    expect(res.status).toBe(422);
    expect(res.body.error.details?.fieldErrors[field]).toBeDefined();
    expect(await getDb().product.count()).toBe(0);
  });

  it("rejects a non-existent category", async () => {
    const res = await create({ ...valid(), categoryId: "cnonexistentcategory00000" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CATEGORY_NOT_FOUND");
  });

  it("rejects an inactive category", async () => {
    await getDb().category.update({ where: { id: snacks }, data: { isActive: false } });
    const res = await create({ ...valid(), categoryId: snacks });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CATEGORY_INACTIVE");
  });

  it("accepts integer prices given as numbers and quantities given as digit strings", async () => {
    const res = await create({ ...valid(), costPrice: 25, sellingPrice: 35.5, openingQuantity: "7" });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ costPrice: "25.00", sellingPrice: "35.50", quantity: 7 });
  });
});

describe("product updates", () => {
  it("updates information without touching quantity", async () => {
    const p = (await create()).body.data;
    const res = await api<Envelope<ProductDto>>(productItem.PATCH as Handler, `/api/products/${p.id}`, {
      method: "PATCH",
      body: { name: "Coke 0.5L", costPrice: "26.10", categoryId: snacks, sku: "coke-05", minStockLevel: 60 },
      params: { id: p.id },
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: "Coke 0.5L",
      sku: "COKE-05",
      costPrice: "26.10",
      categoryName: "Snacks",
      quantity: 50,
      minStockLevel: 60,
      stockStatus: "low",
    });
    expect(await getDb().stockMovement.count({ where: { productId: p.id } })).toBe(1);
  });

  it.each([{ quantity: 999 }, { openingQuantity: 1 }, { name: "x", quantity: 0 }])(
    "refuses direct quantity changes %j",
    async (body) => {
      const p = (await create()).body.data;
      const res = await api<ErrorEnvelope>(productItem.PATCH as Handler, `/api/products/${p.id}`, {
        method: "PATCH",
        body,
        params: { id: p.id },
      });
      expect(res.status).toBe(422);
      expect(JSON.stringify(res.body.error.details)).toMatch(/stock adjustment/i);
      expect((await getDb().product.findUniqueOrThrow({ where: { id: p.id } })).quantity).toBe(50);
    },
  );

  it("rejects moving a product into an inactive category", async () => {
    const p = (await create()).body.data;
    await getDb().category.update({ where: { id: snacks }, data: { isActive: false } });
    const res = await api<ErrorEnvelope>(productItem.PATCH as Handler, `/api/products/${p.id}`, {
      method: "PATCH",
      body: { categoryId: snacks },
      params: { id: p.id },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CATEGORY_INACTIVE");
  });

  it("rejects an SKU already used by another product", async () => {
    await create();
    const other = (await create({ ...valid(), sku: "WATER-1", name: "Water" })).body.data;
    const res = await api<ErrorEnvelope>(productItem.PATCH as Handler, `/api/products/${other.id}`, {
      method: "PATCH",
      body: { sku: "coke-500" },
      params: { id: other.id },
    });
    expect(res.status).toBe(409);
  });
});

describe("archiving", () => {
  it("archives a product, blocks edits and adjustments, and reactivates it", async () => {
    const p = (await create()).body.data;
    const archive = await api<Envelope<ProductDto>>(productStatus.PUT as Handler, `/api/products/${p.id}/status`, {
      method: "PUT",
      body: { isActive: false },
      params: { id: p.id },
    });
    expect(archive.status).toBe(200);
    expect(archive.body.data.isActive).toBe(false);

    const edit = await api<ErrorEnvelope>(productItem.PATCH as Handler, `/api/products/${p.id}`, {
      method: "PATCH",
      body: { name: "New" },
      params: { id: p.id },
    });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe("PRODUCT_ARCHIVED");

    const adjust = await api<ErrorEnvelope>(productMovements.POST as Handler, `/api/products/${p.id}/stock-movements`, {
      body: { quantityChange: 5, reason: "Found extra stock" },
      params: { id: p.id },
    });
    expect(adjust.status).toBe(409);
    expect((await getDb().product.findUniqueOrThrow({ where: { id: p.id } })).quantity).toBe(50);

    const restore = await api<Envelope<ProductDto>>(productStatus.PUT as Handler, `/api/products/${p.id}/status`, {
      method: "PUT",
      body: { isActive: true },
      params: { id: p.id },
    });
    expect(restore.body.data.isActive).toBe(true);
  });

  it("cannot reactivate a product whose category is inactive", async () => {
    const p = (await create()).body.data;
    await api(productStatus.PUT as Handler, `/api/products/${p.id}/status`, { method: "PUT", body: { isActive: false }, params: { id: p.id } });
    const off = await api(categoryStatus.PUT as Handler, `/api/categories/${drinks}/status`, {
      method: "PUT",
      body: { isActive: false },
      params: { id: drinks },
    });
    expect(off.status).toBe(200); // no ACTIVE products left in the category
    const res = await api<ErrorEnvelope>(productStatus.PUT as Handler, `/api/products/${p.id}/status`, {
      method: "PUT",
      body: { isActive: true },
      params: { id: p.id },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CATEGORY_INACTIVE");
  });

  it("products with stock history cannot be deleted, even directly in the database", async () => {
    const p = (await create()).body.data;
    expect("DELETE" in productItem).toBe(false);
    await expect(getDb().product.delete({ where: { id: p.id } })).rejects.toThrow();
  });
});

describe("listing, search and filters", () => {
  beforeEach(async () => {
    await create({ ...valid(), sku: "COKE-500", name: "Coca-Cola 500ml", openingQuantity: 50, minStockLevel: 10 }); // in
    await create({ ...valid(), sku: "FANTA-330", name: "Fanta 330ml", openingQuantity: 10, minStockLevel: 10 }); // low (boundary)
    await create({ ...valid(), sku: "CHIPS-1", name: "Potato Chips", categoryId: snacks, openingQuantity: 0, minStockLevel: 5 }); // out
  });

  async function list(query: string) {
    const res = await api<Envelope<Page<ProductDto>>>(products.GET as Handler, `/api/products${query}`);
    expect(res.status).toBe(200);
    return res.body.data;
  }

  it("searches by name (case-insensitive) or SKU", async () => {
    expect((await list("?q=fanta")).items.map((p) => p.sku)).toEqual(["FANTA-330"]);
    expect((await list("?q=chips-1")).items.map((p) => p.sku)).toEqual(["CHIPS-1"]);
  });

  it("filters by category", async () => {
    expect((await list(`?categoryId=${snacks}`)).items.map((p) => p.sku)).toEqual(["CHIPS-1"]);
  });

  it("filters by stock status (low includes the quantity = minimum boundary and out-of-stock)", async () => {
    expect((await list("?stock=low&sort=sku")).items.map((p) => p.sku)).toEqual(["CHIPS-1", "FANTA-330"]);
    expect((await list("?stock=out")).items.map((p) => p.sku)).toEqual(["CHIPS-1"]);
    expect((await list("?stock=in")).items.map((p) => p.sku)).toEqual(["COKE-500"]);
  });

  it("excludes archived products by default and paginates", async () => {
    const chips = await getDb().product.findUniqueOrThrow({ where: { sku: "CHIPS-1" } });
    await getDb().product.update({ where: { id: chips.id }, data: { isActive: false } });
    expect((await list("")).total).toBe(2);
    expect((await list("?status=archived")).items.map((p) => p.sku)).toEqual(["CHIPS-1"]);
    const page = await list("?status=all&pageSize=2&page=2");
    expect(page).toMatchObject({ total: 3, totalPages: 2 });
    expect(page.items).toHaveLength(1);
  });

  it("ignores invalid filter values instead of failing", async () => {
    expect((await list("?stock=weird&status=nope&page=-4")).total).toBe(3);
  });
});
