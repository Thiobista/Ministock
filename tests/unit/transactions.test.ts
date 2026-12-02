import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { businessToday, formatBusinessDate, isValidIsoDate } from "@/lib/dates";
import { fromCents, multiplyMoney, subtractMoney, sumMoney, toCents } from "@/lib/money";
import { formatReference, parseReferenceNumber } from "@/lib/references";
import { purchaseCreateSchema, purchaseListQuerySchema, saleCreateSchema, saleListQuerySchema } from "@/lib/validation/transactions";
import { Decimal, inLockOrder } from "@/server/transactions/shared";

const PRODUCT_A = "caaaaaaaaaaaaaaaaaaaaaaaa";
const PRODUCT_B = "cbbbbbbbbbbbbbbbbbbbbbbbb";

describe("business dates (Africa/Addis_Ababa, UTC+3)", () => {
  it("rolls over at 21:00 UTC", () => {
    expect(businessToday(new Date("2026-12-02T20:59:59Z"))).toBe("2026-12-02");
    expect(businessToday(new Date("2026-12-02T21:00:00Z"))).toBe("2026-12-03");
  });

  it.each([
    ["2026-02-28", true],
    ["2028-02-29", true],
    ["2026-02-29", false],
    ["2026-13-01", false],
    ["2026-1-01", false],
    ["", false],
  ])("isValidIsoDate(%j) = %s", (value, expected) => {
    expect(isValidIsoDate(value)).toBe(expected);
  });

  it("formats calendar dates without time-zone shifts", () => {
    expect(formatBusinessDate("2026-01-01")).toBe("01 Jan 2026");
  });
});

describe("exact money preview arithmetic (BigInt cents)", () => {
  it("multiplies and sums without floating-point error", () => {
    expect(multiplyMoney("0.10", 3)).toBe("0.30");
    expect(multiplyMoney("19.99", 7)).toBe("139.93");
    expect(multiplyMoney("9999999999.99", 1_000_000_000)).toBe("9999999999990000000.00");
    expect(sumMoney(["0.10", "0.20"])).toBe("0.30");
    expect(subtractMoney("300.00", "220.00")).toBe("80.00");
    expect(subtractMoney("7.50", "10.00")).toBe("-2.50");
  });

  it("rejects malformed amounts", () => {
    expect(toCents("1.234")).toBeNull();
    expect(toCents("abc")).toBeNull();
    expect(multiplyMoney("1", 1.5)).toBeNull();
    expect(fromCents(toCents("5") ?? BigInt(0))).toBe("5.00");
  });

  it("matches the server's Decimal arithmetic", () => {
    for (const [unit, qty] of [["0.10", 3], ["19.99", 7], ["1234567.89", 1000], ["0.01", 999999]] as const) {
      expect(multiplyMoney(unit, qty)).toBe(new Decimal(unit).mul(qty).toFixed(2));
    }
  });
});

describe("references", () => {
  it("formats and parses", () => {
    expect(formatReference("PUR", 42)).toBe("PUR-000042");
    expect(formatReference("SAL", 1234567)).toBe("SAL-1234567");
    for (const term of ["PUR-000042", "pur-42", "PUR42", "000042", "42", " PUR - 42 "]) {
      expect(parseReferenceNumber("PUR", term)).toBe(42);
    }
    for (const term of ["SAL-42", "PUR-", "0", "abc", "PUR-1x", "9999999999"]) {
      expect(parseReferenceNumber("PUR", term)).toBeNull();
    }
  });
});

describe("purchase input", () => {
  const valid = {
    supplierId: "",
    purchaseDate: "2026-01-15",
    notes: "  ",
    items: [{ productId: PRODUCT_A, quantity: "3", unitCost: "12.5" }],
    clientRequestId: randomUUID(),
  };

  it("normalizes valid input", () => {
    expect(purchaseCreateSchema.parse(valid)).toMatchObject({
      supplierId: null,
      notes: null,
      items: [{ productId: PRODUCT_A, quantity: 3, unitCost: "12.50" }],
    });
  });

  it("reports duplicate products on the later line", () => {
    const result = purchaseCreateSchema.safeParse({
      ...valid,
      items: [valid.items[0], { productId: PRODUCT_B, quantity: 1, unitCost: "1" }, valid.items[0]],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toEqual(["items.2.productId"]);
  });

  it.each([
    ["no items", { items: [] }],
    ["too many items", { items: Array.from({ length: 101 }, () => valid.items[0]) }],
    ["unknown key", { totalAmount: "1.00" }],
    ["line total sent", { items: [{ ...valid.items[0], lineTotal: "1" }] }],
    ["zero quantity", { items: [{ ...valid.items[0], quantity: 0 }] }],
    ["negative cost", { items: [{ ...valid.items[0], unitCost: "-1" }] }],
    ["missing product", { items: [{ ...valid.items[0], productId: "" }] }],
    ["future date", { purchaseDate: "2999-01-01" }],
    ["missing request id", { clientRequestId: undefined }],
  ])("rejects %s", (_name, override) => {
    expect(purchaseCreateSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});

describe("sale input", () => {
  const valid = { saleDate: "2026-01-16", items: [{ productId: PRODUCT_A, quantity: 2 }], clientRequestId: randomUUID() };

  it("accepts product + quantity only", () => {
    expect(saleCreateSchema.parse(valid).items).toEqual([{ productId: PRODUCT_A, quantity: 2 }]);
  });

  it.each([
    ["client price", { items: [{ productId: PRODUCT_A, quantity: 1, unitPrice: "0.01" }] }],
    ["client cost", { items: [{ productId: PRODUCT_A, quantity: 1, unitCost: "0.01" }] }],
    ["client total", { totalAmount: "0.01" }],
    ["client COGS", { totalCost: "0.01" }],
    ["fractional quantity", { items: [{ productId: PRODUCT_A, quantity: 1.5 }] }],
    ["duplicate product", { items: [{ productId: PRODUCT_A, quantity: 1 }, { productId: PRODUCT_A, quantity: 1 }] }],
  ])("rejects %s", (_name, override) => {
    expect(saleCreateSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});

describe("history query", () => {
  it("falls back to defaults for malformed filters", () => {
    expect(saleListQuerySchema.parse({ from: "2026-02-30", to: "x", sort: "weird", page: "-3" })).toMatchObject({
      from: undefined,
      to: undefined,
      sort: "newest",
      page: 1,
    });
    expect(purchaseListQuerySchema.parse({ supplierId: "nope", from: "2026-01-01" })).toMatchObject({ supplierId: undefined, from: "2026-01-01" });
  });
});

describe("lock order", () => {
  it("sorts lines by product id and keeps each line's request position", () => {
    const ordered = inLockOrder([
      { productId: PRODUCT_B, quantity: 1 },
      { productId: PRODUCT_A, quantity: 2 },
    ]);
    expect(ordered.map((l) => [l.productId, l.index])).toEqual([
      [PRODUCT_A, 1],
      [PRODUCT_B, 0],
    ]);
  });
});
