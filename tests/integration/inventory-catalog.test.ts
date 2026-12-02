import { beforeEach, describe, expect, it } from "vitest";
import * as categoryItem from "@/app/api/categories/[id]/route";
import * as categoryStatus from "@/app/api/categories/[id]/status/route";
import * as categories from "@/app/api/categories/route";
import * as supplierItem from "@/app/api/suppliers/[id]/route";
import * as supplierStatus from "@/app/api/suppliers/[id]/status/route";
import * as suppliers from "@/app/api/suppliers/route";
import type { CategoryDto } from "@/server/inventory/categories";
import type { SupplierDto } from "@/server/inventory/suppliers";
import type { Page } from "@/server/pagination";
import { getDb } from "@/server/db";
import { createAdmin, resetDatabase, signInAsAdmin } from "./helpers";
import { type Envelope, type ErrorEnvelope, type Handler, makeApi } from "./inventory-api";

let cookie = "";
const api = makeApi(() => cookie);

beforeEach(async () => {
  await resetDatabase();
  await createAdmin();
  cookie = await signInAsAdmin();
});

async function newCategory(name: string) {
  const res = await api<Envelope<CategoryDto>>(categories.POST as Handler, "/api/categories", { body: { name } });
  expect(res.status).toBe(201);
  return res.body.data;
}

async function newProductIn(categoryId: string, sku = "P-1") {
  const { createProduct } = await import("@/server/inventory/products");
  const admin = await getDb().user.findFirstOrThrow();
  return createProduct(
    { name: "Thing", sku, description: null, categoryId, costPrice: "1.00", sellingPrice: "2.00", minStockLevel: 0, openingQuantity: 0 },
    admin.id,
  );
}

describe("categories API", () => {
  it("creates a category with whitespace normalized", async () => {
    const created = await newCategory("  Soft   Drinks ");
    expect(created).toMatchObject({ name: "Soft Drinks", description: null, isActive: true, productCount: 0 });
  });

  it("rejects duplicate names regardless of case and spacing (409)", async () => {
    await newCategory("Soft Drinks");
    for (const name of ["soft drinks", " SOFT  DRINKS "]) {
      const res = await api<ErrorEnvelope>(categories.POST as Handler, "/api/categories", { body: { name } });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("CATEGORY_NAME_TAKEN");
      expect(res.body.error.details?.fieldErrors.name).toBeDefined();
    }
    expect(await getDb().category.count()).toBe(1);
  });

  it("validates input: empty and over-long names, unknown fields", async () => {
    for (const body of [{ name: "   " }, { name: "x".repeat(61) }, { name: "Ok", isActive: false }, {}]) {
      const res = await api(categories.POST as Handler, "/api/categories", { body });
      expect(res.status).toBe(422);
    }
  });

  it("updates name and description, keeping uniqueness", async () => {
    const a = await newCategory("Drinks");
    await newCategory("Snacks");
    const ok = await api<Envelope<CategoryDto>>(categoryItem.PATCH as Handler, `/api/categories/${a.id}`, {
      method: "PATCH",
      body: { name: "Beverages", description: "Cold and hot drinks" },
      params: { id: a.id },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ name: "Beverages", description: "Cold and hot drinks" });

    const clash = await api<ErrorEnvelope>(categoryItem.PATCH as Handler, `/api/categories/${a.id}`, {
      method: "PATCH",
      body: { name: "SNACKS" },
      params: { id: a.id },
    });
    expect(clash.status).toBe(409);
  });

  it("deactivates an unused category, refuses edits while inactive, and reactivates", async () => {
    const c = await newCategory("Seasonal");
    const off = await api<Envelope<CategoryDto>>(categoryStatus.PUT as Handler, `/api/categories/${c.id}/status`, {
      method: "PUT",
      body: { isActive: false },
      params: { id: c.id },
    });
    expect(off.status).toBe(200);
    expect(off.body.data.isActive).toBe(false);

    const edit = await api<ErrorEnvelope>(categoryItem.PATCH as Handler, `/api/categories/${c.id}`, {
      method: "PATCH",
      body: { name: "Other" },
      params: { id: c.id },
    });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe("CATEGORY_ARCHIVED");

    const on = await api<Envelope<CategoryDto>>(categoryStatus.PUT as Handler, `/api/categories/${c.id}/status`, {
      method: "PUT",
      body: { isActive: true },
      params: { id: c.id },
    });
    expect(on.body.data.isActive).toBe(true);
  });

  it("refuses to deactivate a category with active products (409) and leaves it active", async () => {
    const c = await newCategory("Drinks");
    await newProductIn(c.id);
    const res = await api<ErrorEnvelope>(categoryStatus.PUT as Handler, `/api/categories/${c.id}/status`, {
      method: "PUT",
      body: { isActive: false },
      params: { id: c.id },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CATEGORY_HAS_ACTIVE_PRODUCTS");
    expect((await getDb().category.findUniqueOrThrow({ where: { id: c.id } })).isActive).toBe(true);
  });

  it("prevents deletion when products are linked, allows it for unused categories", async () => {
    const used = await newCategory("Drinks");
    await newProductIn(used.id);
    const blocked = await api<ErrorEnvelope>(categoryItem.DELETE as Handler, `/api/categories/${used.id}`, {
      method: "DELETE",
      params: { id: used.id },
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("CATEGORY_IN_USE");
    expect(await getDb().category.count({ where: { id: used.id } })).toBe(1);

    const unused = await newCategory("Typo Category");
    const deleted = await api(categoryItem.DELETE as Handler, `/api/categories/${unused.id}`, {
      method: "DELETE",
      params: { id: unused.id },
    });
    expect(deleted.status).toBe(200);
    expect(await getDb().category.count({ where: { id: unused.id } })).toBe(0);
  });

  it("the database itself refuses to delete a category referenced by a product", async () => {
    const c = await newCategory("Drinks");
    await newProductIn(c.id);
    await expect(getDb().category.delete({ where: { id: c.id } })).rejects.toThrow();
  });

  it("lists with search, status filter and pagination", async () => {
    for (const name of ["Alpha", "Beta", "Gamma", "Delta"]) await newCategory(name);
    const all = await api<Envelope<Page<CategoryDto>>>(categories.GET as Handler, "/api/categories?pageSize=2&page=2");
    expect(all.body.data).toMatchObject({ total: 4, totalPages: 2, page: 2, pageSize: 2 });
    expect(all.body.data.items.map((c) => c.name)).toEqual(["Delta", "Gamma"]);

    const search = await api<Envelope<Page<CategoryDto>>>(categories.GET as Handler, "/api/categories?q=ETA");
    expect(search.body.data.items.map((c) => c.name)).toEqual(["Beta"]);
  });

  it("returns 404 for unknown and malformed ids", async () => {
    for (const id of ["cxxxxxxxxxxxxxxxxxxxxxxxx", "not-an-id"]) {
      const res = await api(categoryItem.GET as Handler, `/api/categories/${id}`, { params: { id } });
      expect(res.status).toBe(404);
    }
  });

  it("requires an admin session and a trusted origin", async () => {
    expect((await api(categories.GET as Handler, "/api/categories", { noAuth: true })).status).toBe(401);
    expect(
      (await api(categories.POST as Handler, "/api/categories", { body: { name: "X" }, origin: "https://evil.example" })).status,
    ).toBe(403);
  });
});

describe("suppliers API", () => {
  async function newSupplier(body: Record<string, unknown>) {
    return api<Envelope<SupplierDto> & ErrorEnvelope>(suppliers.POST as Handler, "/api/suppliers", { body });
  }

  it("creates a supplier with normalized optional contact fields", async () => {
    const res = await newSupplier({
      name: "  Ethio   Beverages ",
      contactPerson: " Abebe  Kebede ",
      phone: "+251 911-234 567",
      email: " Sales@EthioBev.ET ",
      address: "  Bole Road\r\nAddis Ababa  ",
      notes: "",
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: "Ethio Beverages",
      contactPerson: "Abebe Kebede",
      phone: "+251 911-234 567",
      email: "sales@ethiobev.et",
      address: "Bole Road\nAddis Ababa",
      notes: null,
      isActive: true,
    });
  });

  it("accepts a supplier with only a name", async () => {
    const res = await newSupplier({ name: "Local Market" });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ contactPerson: null, phone: null, email: null, address: null, notes: null });
  });

  it.each([
    [{ name: "A", email: "not-an-email" }, "email"],
    [{ name: "A", phone: "12" }, "phone"],
    [{ name: "A", phone: "call me" }, "phone"],
    [{ name: "A", phone: "+1234567890123456" }, "phone"],
    [{ name: "x".repeat(121) }, "name"],
    [{ name: "A", notes: "n".repeat(1001) }, "notes"],
  ])("rejects invalid optional fields %j", async (body, field) => {
    const res = await newSupplier(body);
    expect(res.status).toBe(422);
    expect(res.body.error.details?.fieldErrors[field]).toBeDefined();
  });

  it("rejects duplicate supplier names case-insensitively", async () => {
    await newSupplier({ name: "Ethio Beverages" });
    const res = await newSupplier({ name: "ETHIO beverages" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SUPPLIER_NAME_TAKEN");
  });

  it("updates fields and clears an optional field with an empty string", async () => {
    const created = (await newSupplier({ name: "Acme", phone: "0911234567", email: "a@acme.et" })).body.data;
    const res = await api<Envelope<SupplierDto>>(supplierItem.PATCH as Handler, `/api/suppliers/${created.id}`, {
      method: "PATCH",
      body: { phone: "", contactPerson: "Sara" },
      params: { id: created.id },
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ phone: null, contactPerson: "Sara", email: "a@acme.et" });
  });

  it("deactivates (archives) instead of deleting, blocks edits while archived", async () => {
    const created = (await newSupplier({ name: "Acme" })).body.data;
    const off = await api<Envelope<SupplierDto>>(supplierStatus.PUT as Handler, `/api/suppliers/${created.id}/status`, {
      method: "PUT",
      body: { isActive: false },
      params: { id: created.id },
    });
    expect(off.body.data.isActive).toBe(false);

    const edit = await api<ErrorEnvelope>(supplierItem.PATCH as Handler, `/api/suppliers/${created.id}`, {
      method: "PATCH",
      body: { notes: "x" },
      params: { id: created.id },
    });
    expect(edit.status).toBe(409);

    expect("DELETE" in supplierItem).toBe(false); // no delete endpoint exists
    expect(await getDb().supplier.count()).toBe(1);

    const list = await api<Envelope<Page<SupplierDto>>>(suppliers.GET as Handler, "/api/suppliers?status=archived");
    expect(list.body.data.items.map((s) => s.name)).toEqual(["Acme"]);
  });

  it("searches by name, contact, phone and email", async () => {
    await newSupplier({ name: "Acme", contactPerson: "Sara Tadesse" });
    await newSupplier({ name: "Blue Nile Traders", email: "info@bluenile.et" });
    const bySara = await api<Envelope<Page<SupplierDto>>>(suppliers.GET as Handler, "/api/suppliers?q=sara");
    expect(bySara.body.data.items.map((s) => s.name)).toEqual(["Acme"]);
    const byEmail = await api<Envelope<Page<SupplierDto>>>(suppliers.GET as Handler, "/api/suppliers?q=bluenile");
    expect(byEmail.body.data.items.map((s) => s.name)).toEqual(["Blue Nile Traders"]);
  });
});
