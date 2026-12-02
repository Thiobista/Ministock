import { describe, expect, it } from "vitest";
import { formatAmount, formatMoney } from "@/lib/money";
import { collapseWhitespace, moneySchema, normalizeMoneyString, wholeNumber } from "@/lib/validation/common";
import {
  categoryCreateSchema,
  productCreateSchema,
  productListQuerySchema,
  productUpdateSchema,
  skuSchema,
  stockAdjustmentSchema,
  supplierCreateSchema,
} from "@/lib/validation/inventory";
import { stockStatusOf } from "@/server/inventory/products";

describe("money parsing (exact decimal strings, no floating point)", () => {
  const price = moneySchema("Price");

  it.each([
    ["25", "25.00"],
    ["25.5", "25.50"],
    ["0.10", "0.10"],
    ["007.10", "7.10"],
    [" 12.34 ", "12.34"],
    [35.5, "35.50"],
    [0, "0.00"],
    ["9999999999.99", "9999999999.99"],
  ])("%j → %s", (input, expected) => {
    expect(price.parse(input)).toBe(expected);
  });

  it.each(["-1", "1.234", "1e3", "12,50", "", "abc", "99999999999", 0.1 + 0.2, Number.NaN, Infinity])("rejects %j", (input) => {
    expect(price.safeParse(input).success).toBe(false);
  });

  it("normalizeMoneyString pads without arithmetic", () => {
    expect(normalizeMoneyString("5")).toBe("5.00");
    expect(normalizeMoneyString("0005.5")).toBe("5.50");
  });
});

describe("money formatting", () => {
  it.each([
    ["0.00", "0.00"],
    ["1234.5", "1,234.50"],
    ["1234567.89", "1,234,567.89"],
    ["8642035.50", "8,642,035.50"],
    ["-12", "-12.00"],
  ])("%s → %s", (input, expected) => {
    expect(formatAmount(input)).toBe(expected);
  });

  it("prefixes the currency", () => {
    expect(formatMoney("15000")).toBe("ETB 15,000.00");
  });
});

describe("whole numbers", () => {
  const qty = wholeNumber("Quantity");
  it("accepts integers and digit strings", () => {
    expect(qty.parse(5)).toBe(5);
    expect(qty.parse(" 12 ")).toBe(12);
    expect(qty.parse(0)).toBe(0);
  });
  it.each([-1, 1.5, "1.5", "", "abc", 1_000_000_001, null])("rejects %j", (input) => {
    expect(qty.safeParse(input).success).toBe(false);
  });
});

describe("normalization", () => {
  it("collapses whitespace in names", () => {
    expect(collapseWhitespace("  Soft \t\n Drinks  ")).toBe("Soft Drinks");
    expect(categoryCreateSchema.parse({ name: "  Soft   Drinks " }).name).toBe("Soft Drinks");
  });

  it("uppercases and trims SKUs, restricting the alphabet", () => {
    expect(skuSchema.parse(" coke-500 ")).toBe("COKE-500");
    expect(skuSchema.parse("a.b_c/d-1")).toBe("A.B_C/D-1");
    for (const bad of ["", "  ", "-lead", "has space", "émoji", "x".repeat(41)]) {
      expect(skuSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("normalizes supplier contact fields and treats blanks as empty", () => {
    const parsed = supplierCreateSchema.parse({ name: "Acme", email: " A@B.ET ", phone: "", notes: "   " });
    expect(parsed).toMatchObject({ email: "a@b.et", phone: null, notes: null });
  });
});

describe("product schemas", () => {
  const base = {
    name: "Water",
    sku: "w-1",
    categoryId: "ckabcdefghijklmnopqrstu12",
    costPrice: "10",
    sellingPrice: "15",
    minStockLevel: 5,
    openingQuantity: 0,
  };

  it("requires an opening quantity on create (zero allowed)", () => {
    expect(productCreateSchema.parse(base).openingQuantity).toBe(0);
    const { openingQuantity: _omit, ...withoutOpening } = base;
    void _omit;
    expect(productCreateSchema.safeParse(withoutOpening).success).toBe(false);
  });

  it("rejects quantity keys on update with an explanatory message", () => {
    for (const key of ["quantity", "openingQuantity", "quantityChange"]) {
      const result = productUpdateSchema.safeParse({ name: "X", [key]: 3 });
      expect(result.success).toBe(false);
      expect(JSON.stringify(result.error?.issues)).toMatch(/stock adjustment/);
    }
  });

  it("requires at least one field on update", () => {
    expect(productUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("list query falls back to safe defaults for invalid values", () => {
    expect(productListQuerySchema.parse({ stock: "bogus", status: "x", page: "-3", pageSize: "100000", categoryId: "../etc" })).toMatchObject({
      stock: "all",
      status: "active",
      page: 1,
      pageSize: 20,
      categoryId: undefined,
    });
  });
});

describe("stock adjustment schema", () => {
  it("requires a non-zero whole change and a reason", () => {
    expect(stockAdjustmentSchema.parse({ quantityChange: -3, reason: "  Damaged   goods " })).toMatchObject({
      quantityChange: -3,
      reason: "Damaged goods",
    });
    for (const input of [
      { quantityChange: 0, reason: "Fine" },
      { quantityChange: 2.5, reason: "Fine" },
      { quantityChange: 2 },
      { quantityChange: 2, reason: "  " },
      { quantityChange: 2, reason: "ok", clientRequestId: "not-a-uuid" },
    ]) {
      expect(stockAdjustmentSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("stock status", () => {
  it.each([
    [0, 0, "out"],
    [0, 5, "out"],
    [5, 5, "low"],
    [4, 5, "low"],
    [6, 5, "in"],
    [1, 0, "in"],
  ] as const)("quantity %i with minimum %i → %s", (quantity, min, expected) => {
    expect(stockStatusOf(quantity, min)).toBe(expected);
  });
});
