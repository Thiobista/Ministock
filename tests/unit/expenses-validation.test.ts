import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { businessMonthStart, businessToday } from "@/lib/dates";
import {
  expenseAmountSchema,
  expenseCreateSchema,
  expenseListQuerySchema,
  expenseUpdateSchema,
  expenseVoidSchema,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
} from "@/lib/validation/expenses";

const CATEGORY = "caaaaaaaaaaaaaaaaaaaaaaaa";

describe("expense amount (exact decimal string, > 0)", () => {
  it.each([
    ["1", "1.00"],
    ["0.01", "0.01"],
    ["1500.5", "1500.50"],
    ["1,500.50", "1500.50"],
    [" 007.10 ", "7.10"],
    [25, "25.00"],
    ["9999999999.99", "9999999999.99"],
  ])("%j → %s", (input, expected) => {
    expect(expenseAmountSchema.parse(input)).toBe(expected);
  });

  it.each(["0", "0.00", "-1", "-0.01", "1.001", "1e3", "", "abc", "99999999999", 0, -5, 0.1 + 0.2, Number.NaN, Infinity, null])(
    "rejects %j",
    (input) => {
      expect(expenseAmountSchema.safeParse(input).success).toBe(false);
    },
  );
});

describe("expense create input", () => {
  const valid = {
    categoryId: CATEGORY,
    amount: "250",
    description: "  Generator repair  ",
    expenseDate: "2026-11-30",
    paymentMethod: "MOBILE_MONEY",
    clientRequestId: randomUUID(),
  };

  it("normalizes valid input", () => {
    expect(expenseCreateSchema.parse(valid)).toMatchObject({ amount: "250.00", description: "Generator repair", paymentMethod: "MOBILE_MONEY" });
  });

  it.each([
    ["missing category", { categoryId: undefined }],
    ["empty category", { categoryId: "" }],
    ["bad category id", { categoryId: "not an id" }],
    ["unknown payment method", { paymentMethod: "CARD" }],
    ["lowercase payment method", { paymentMethod: "cash" }],
    ["future date", { expenseDate: "2999-01-01" }],
    ["impossible date", { expenseDate: "2026-02-29" }],
    ["before 2000", { expenseDate: "1999-12-31" }],
    ["blank description", { description: " \n " }],
    ["client total", { netProfit: "5.00" }],
    ["client status", { voidedAt: "2026-01-01T00:00:00Z" }],
    ["no request id", { clientRequestId: undefined }],
  ])("rejects %s", (_name, override) => {
    expect(expenseCreateSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });

  it("offers exactly the four payment methods with labels", () => {
    expect(PAYMENT_METHODS).toEqual(["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "OTHER"]);
    expect(PAYMENT_METHODS.map((m) => PAYMENT_METHOD_LABELS[m])).toEqual(["Cash", "Bank transfer", "Mobile money", "Other"]);
  });
});

describe("expense update and void input", () => {
  it("accepts partial updates but not an empty one or unknown keys", () => {
    expect(expenseUpdateSchema.parse({ amount: "10" })).toEqual({ amount: "10.00" });
    expect(expenseUpdateSchema.safeParse({}).success).toBe(false);
    expect(expenseUpdateSchema.safeParse({ voidedAt: null }).success).toBe(false);
    expect(expenseUpdateSchema.safeParse({ amount: "0" }).success).toBe(false);
  });

  it("requires a meaningful void reason", () => {
    expect(expenseVoidSchema.parse({ reason: "  Entered   twice " })).toEqual({ reason: "Entered twice" });
    expect(expenseVoidSchema.safeParse({ reason: "no" }).success).toBe(false);
    expect(expenseVoidSchema.safeParse({}).success).toBe(false);
  });
});

describe("expense list query", () => {
  it("falls back to defaults for malformed filters", () => {
    expect(expenseListQuerySchema.parse({ from: "2026-02-30", status: "deleted", sort: "x", categoryId: "?" })).toMatchObject({
      from: undefined,
      status: "all",
      sort: "newest",
      categoryId: undefined,
      page: 1,
    });
    expect(expenseListQuerySchema.parse({ status: "voided", sort: "amount_asc", from: "2026-11-01" })).toMatchObject({
      status: "voided",
      sort: "amount_asc",
      from: "2026-11-01",
    });
  });
});

describe("business month (Africa/Addis_Ababa)", () => {
  it("rolls over at local midnight on the last day of the month", () => {
    expect(businessMonthStart(businessToday(new Date("2026-03-31T20:59:59Z")))).toBe("2026-03-01");
    expect(businessMonthStart(businessToday(new Date("2026-03-31T21:00:00Z")))).toBe("2026-04-01");
    expect(businessMonthStart(businessToday(new Date("2026-12-31T21:00:00Z")))).toBe("2027-01-01");
  });
});
