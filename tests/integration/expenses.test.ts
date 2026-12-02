import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import * as categoriesRoute from "@/app/api/expense-categories/route";
import * as categoryStatusRoute from "@/app/api/expense-categories/[id]/status/route";
import * as expenseItemRoute from "@/app/api/expenses/[id]/route";
import * as expenseVoidRoute from "@/app/api/expenses/[id]/void/route";
import * as expensesRoute from "@/app/api/expenses/route";
import * as financialRoute from "@/app/api/dashboard/financial/route";
import { businessToday } from "@/lib/dates";
import { getDb } from "@/server/db";
import type { ExpenseCategoryDto } from "@/server/expenses/categories";
import { createExpense, type ExpenseCreateResult, type ExpenseDetailDto, type ExpensePage, voidExpense } from "@/server/expenses/expenses";
import { findLedgerDiscrepancies } from "@/server/inventory/stock";
import { type FinancialMetrics, getFinancialMetrics, getFinancialTotals } from "@/server/transactions/financials";
import type { Envelope, ErrorEnvelope, Handler } from "./inventory-api";
import { transactionFixtures } from "./transactions-fixtures";

const f = transactionFixtures();
const cat: Record<string, string> = {};

beforeEach(async () => {
  await f.setUp();
  for (const name of ["Rent", "Electricity", "Salary", "Transport", "Other"]) {
    cat[name] = (await getDb().expenseCategory.create({ data: { name, isDefault: true } })).id;
  }
});

type ExpenseBody = Record<string, unknown>;

function validBody(overrides: ExpenseBody = {}): ExpenseBody {
  return {
    categoryId: cat.Rent,
    amount: "15000.00",
    description: "December shop rent",
    expenseDate: "2026-11-30",
    paymentMethod: "BANK_TRANSFER",
    clientRequestId: randomUUID(),
    ...overrides,
  };
}

function postExpense(body: ExpenseBody, options: { noAuth?: boolean; origin?: string | null } = {}) {
  return f.api<Envelope<ExpenseCreateResult> & ErrorEnvelope>(expensesRoute.POST as Handler, "/api/expenses", { body, ...options });
}

function patchExpense(id: string, body: ExpenseBody, options: { noAuth?: boolean; origin?: string | null } = {}) {
  return f.api<Envelope<ExpenseDetailDto> & ErrorEnvelope>(expenseItemRoute.PATCH as Handler, `/api/expenses/${id}`, {
    method: "PATCH",
    body,
    params: { id },
    ...options,
  });
}

function voidRequest(id: string, reason: unknown = "Entered twice", options: { noAuth?: boolean; origin?: string | null } = {}) {
  return f.api<Envelope<ExpenseDetailDto> & ErrorEnvelope>(expenseVoidRoute.POST as Handler, `/api/expenses/${id}/void`, {
    body: { reason },
    params: { id },
    ...options,
  });
}

function list(query = "") {
  return f.api<Envelope<ExpensePage>>(expensesRoute.GET as Handler, `/api/expenses${query}`);
}

async function record(overrides: ExpenseBody = {}): Promise<string> {
  const res = await postExpense(validBody(overrides));
  expect(res.status).toBe(201);
  return res.body.data.expense.id;
}

describe("creating an expense", () => {
  it("records a valid expense with exact amount, category, date and payment method", async () => {
    const res = await postExpense(validBody({ amount: "1234567.89", description: "  Rent for  December \n" }));
    expect(res.status).toBe(201);
    expect(res.body.data.replayed).toBe(false);
    expect(res.body.data.expense).toMatchObject({
      reference: "EXP-000001",
      categoryId: cat.Rent,
      categoryName: "Rent",
      amount: "1234567.89",
      description: "Rent for  December",
      expenseDate: "2026-11-30",
      paymentMethod: "BANK_TRANSFER",
      status: "RECORDED",
      voidedAt: null,
      createdBy: "admin@ministock.test",
    });
    const row = await getDb().expense.findFirstOrThrow();
    expect(row.amount.toFixed(2)).toBe("1234567.89");
  });

  it("normalizes amounts as exact decimals (no floating point)", async () => {
    const a = await postExpense(validBody({ amount: "0.1" }));
    const b = await postExpense(validBody({ amount: 25 }));
    const c = await postExpense(validBody({ amount: "1,500.5" }));
    expect([a.body.data.expense.amount, b.body.data.expense.amount, c.body.data.expense.amount]).toEqual(["0.10", "25.00", "1500.50"]);
  });

  it.each([
    ["missing category", { categoryId: undefined }, "categoryId"],
    ["empty category", { categoryId: "" }, "categoryId"],
    ["missing amount", { amount: undefined }, "amount"],
    ["zero amount", { amount: "0" }, "amount"],
    ["zero amount (decimal)", { amount: "0.00" }, "amount"],
    ["negative amount", { amount: "-5" }, "amount"],
    ["three decimals", { amount: "10.005" }, "amount"],
    ["non-numeric amount", { amount: "ten" }, "amount"],
    ["float artefact", { amount: 0.1 + 0.2 }, "amount"],
    ["too large", { amount: "99999999999" }, "amount"],
    ["missing description", { description: undefined }, "description"],
    ["blank description", { description: "   " }, "description"],
    ["long description", { description: "x".repeat(501) }, "description"],
    ["missing date", { expenseDate: undefined }, "expenseDate"],
    ["invalid date", { expenseDate: "2026-02-30" }, "expenseDate"],
    ["malformed date", { expenseDate: "30/11/2026" }, "expenseDate"],
    ["future date", { expenseDate: "2999-01-01" }, "expenseDate"],
    ["invalid payment method", { paymentMethod: "CHEQUE" }, "paymentMethod"],
    ["missing payment method", { paymentMethod: undefined }, "paymentMethod"],
    ["missing request id", { clientRequestId: undefined }, "clientRequestId"],
  ])("rejects %s (422)", async (_name, override, field) => {
    const res = await postExpense(validBody(override));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details?.fieldErrors[field]).toBeDefined();
    expect(await getDb().expense.count()).toBe(0);
  });

  it("rejects client-supplied totals and other unknown fields", async () => {
    for (const extra of [{ netProfit: "1.00" }, { total: "1.00" }, { voidedAt: new Date().toISOString() }, { status: "VOIDED" }]) {
      const res = await postExpense(validBody(extra));
      expect(res.status).toBe(422);
    }
    expect(await getDb().expense.count()).toBe(0);
  });

  it("rejects an unknown category and an archived category", async () => {
    const unknown = await postExpense(validBody({ categoryId: "cnonexistentcategory00000" }));
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe("CATEGORY_NOT_FOUND");

    await getDb().expenseCategory.update({ where: { id: cat.Transport }, data: { isActive: false } });
    const archived = await postExpense(validBody({ categoryId: cat.Transport }));
    expect(archived.status).toBe(422);
    expect(archived.body.error.code).toBe("CATEGORY_INACTIVE");
    expect(archived.body.error.details?.fieldErrors.categoryId).toBeDefined();
    expect(await getDb().expense.count()).toBe(0);
  });

  it("accepts today's business date", async () => {
    expect((await postExpense(validBody({ expenseDate: businessToday() }))).status).toBe(201);
  });

  it("a retried submission (same clientRequestId) is recorded once, also when concurrent", async () => {
    const body = validBody();
    const first = await postExpense(body);
    const retries = await Promise.all(Array.from({ length: 5 }, () => postExpense(body)));
    expect(first.status).toBe(201);
    expect(retries.every((r) => r.status === 200 && r.body.data.replayed && r.body.data.expense.id === first.body.data.expense.id)).toBe(true);

    const input = { categoryId: cat.Salary as string, amount: "500.00", description: "Wages", expenseDate: "2026-11-01", paymentMethod: "CASH" as const, clientRequestId: randomUUID() };
    const racing = await Promise.all(Array.from({ length: 6 }, () => createExpense(input, f.state.adminId)));
    expect(new Set(racing.map((r) => r.expense.id)).size).toBe(1);
    expect(await getDb().expense.count()).toBe(2);
  });

  it("does not touch products or stock", async () => {
    const p = await f.product("STOCK", { quantity: 12 });
    await record({ amount: "999.00" });
    expect((await f.productRow(p.id)).quantity).toBe(12);
    expect(await getDb().stockMovement.count()).toBe(1);
    expect(await findLedgerDiscrepancies()).toEqual([]);
  });
});

describe("updating an expense", () => {
  it("updates fields and keeps the previous values as a revision", async () => {
    const id = await record({ amount: "100.00", description: "Electricity bill", categoryId: cat.Electricity, paymentMethod: "CASH" });
    const res = await patchExpense(id, { amount: "120.50", paymentMethod: "MOBILE_MONEY", expenseDate: "2026-11-15" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      amount: "120.50",
      paymentMethod: "MOBILE_MONEY",
      expenseDate: "2026-11-15",
      description: "Electricity bill",
      updatedBy: "admin@ministock.test",
    });
    expect(res.body.data.revisions).toHaveLength(1);
    expect(res.body.data.revisions[0]).toMatchObject({
      amount: "100.00",
      paymentMethod: "CASH",
      expenseDate: "2026-11-30",
      categoryName: "Electricity",
      description: "Electricity bill",
      changedBy: "admin@ministock.test",
    });

    await patchExpense(id, { categoryId: cat.Other, description: "Electricity (shop + store)" });
    const detail = await f.api<Envelope<ExpenseDetailDto>>(expenseItemRoute.GET as Handler, `/api/expenses/${id}`, { params: { id } });
    expect(detail.body.data.revisions.map((r) => r.amount)).toEqual(["120.50", "100.00"]);
    expect(detail.body.data).toMatchObject({ categoryName: "Other", description: "Electricity (shop + store)" });
  });

  it("an update that changes nothing stores no revision", async () => {
    const id = await record();
    const res = await patchExpense(id, { amount: "15000", description: "December shop rent" });
    expect(res.status).toBe(200);
    expect(res.body.data.revisions).toEqual([]);
  });

  it.each([
    [{}, "formErrors"],
    [{ amount: "0" }, "amount"],
    [{ amount: "-1" }, "amount"],
    [{ paymentMethod: "CARD" }, "paymentMethod"],
    [{ expenseDate: "2026-13-01" }, "expenseDate"],
    [{ description: "" }, "description"],
    [{ status: "VOIDED" }, "formErrors"],
  ])("rejects invalid update %j", async (body, field) => {
    const id = await record();
    const res = await patchExpense(id, body);
    expect(res.status).toBe(422);
    if (field === "formErrors") expect(res.body.error.details?.formErrors.length).toBeGreaterThan(0);
    else expect(res.body.error.details?.fieldErrors[field]).toBeDefined();
    expect((await getDb().expense.findUniqueOrThrow({ where: { id } })).amount.toFixed(2)).toBe("15000.00");
  });

  it("cannot switch to an archived category but can keep one that was archived later", async () => {
    const id = await record({ categoryId: cat.Transport });
    await getDb().expenseCategory.update({ where: { id: cat.Transport }, data: { isActive: false } });
    expect((await patchExpense(id, { amount: "1.00" })).status).toBe(200);

    const other = await record({ categoryId: cat.Rent });
    const res = await patchExpense(other, { categoryId: cat.Transport });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("CATEGORY_INACTIVE");
  });

  it("returns 404 for an unknown expense", async () => {
    expect((await patchExpense("cnonexistentexpense000000", { amount: "1" })).status).toBe(404);
  });
});

describe("voiding an expense", () => {
  it("keeps the record, stores when/who/why and blocks edits and repeated voids", async () => {
    const id = await record({ amount: "250.00" });
    const res = await voidRequest(id, "  Entered   twice ");
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "VOIDED", voidReason: "Entered twice", voidedBy: "admin@ministock.test", amount: "250.00" });
    expect(res.body.data.voidedAt).toEqual(expect.any(String));

    const again = await voidRequest(id, "Again");
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("EXPENSE_ALREADY_VOIDED");

    const edit = await patchExpense(id, { amount: "1.00" });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe("EXPENSE_VOIDED");

    const row = await getDb().expense.findUniqueOrThrow({ where: { id } });
    expect(row.amount.toFixed(2)).toBe("250.00");
    expect(row.voidReason).toBe("Entered twice");
  });

  it("simultaneous void requests: exactly one succeeds", async () => {
    const id = await record();
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => voidRequest(id, `Duplicate ${i}`)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
  });

  it.each([[""], ["ab"], [null], ["x".repeat(501)]])("requires a reason (%j)", async (reason) => {
    const id = await record();
    const res = await voidRequest(id, reason);
    expect(res.status).toBe(422);
    expect((await getDb().expense.findUniqueOrThrow({ where: { id } })).voidedAt).toBeNull();
  });

  it("returns 404 for an unknown expense", async () => {
    expect((await voidRequest("cnonexistentexpense000000")).status).toBe(404);
  });

  it("the database refuses deleting expenses, changing voided ones and editing revisions", async () => {
    const id = await record();
    await patchExpense(id, { amount: "1.00" });
    await expect(getDb().expense.delete({ where: { id } })).rejects.toThrow();
    await expect(getDb().expenseRevision.deleteMany({ where: { expenseId: id } })).rejects.toThrow();
    await expect(getDb().expenseRevision.updateMany({ where: { expenseId: id }, data: { amount: "9.99" } })).rejects.toThrow();
    await expect(getDb().expense.update({ where: { id }, data: { number: 999 } })).rejects.toThrow();

    await voidExpense(id, "Mistake", f.state.adminId);
    await expect(getDb().expense.update({ where: { id }, data: { amount: "2.00" } })).rejects.toThrow();
    await expect(getDb().expense.update({ where: { id }, data: { voidedAt: null, voidReason: null, voidedById: null } })).rejects.toThrow();
    await expect(getDb().expense.create({
      data: { categoryId: cat.Rent as string, amount: "0.00", description: "Zero", expenseDate: new Date("2026-01-01"), paymentMethod: "CASH", clientRequestId: randomUUID() },
    })).rejects.toThrow();
    expect(await getDb().expense.count()).toBe(1);
  });
});

describe("expense history: filters, pagination and period totals", () => {
  async function seed() {
    await record({ description: "November rent", amount: "10000.00", expenseDate: "2026-11-01", categoryId: cat.Rent }); // EXP-1
    await record({ description: "Electricity bill", amount: "850.25", expenseDate: "2026-11-10", categoryId: cat.Electricity }); // EXP-2
    await record({ description: "Staff salary", amount: "6000.00", expenseDate: "2026-11-30", categoryId: cat.Salary }); // EXP-3
    await record({ description: "Taxi to supplier", amount: "120.10", expenseDate: "2026-12-01", categoryId: cat.Transport }); // EXP-4
    const voided = await record({ description: "Duplicate rent", amount: "10000.00", expenseDate: "2026-11-01", categoryId: cat.Rent }); // EXP-5
    await voidExpense(voided, "Entered twice", f.state.adminId);
  }

  it("lists newest first with pagination and a total that excludes voided expenses", async () => {
    await seed();
    const page1 = await list("?pageSize=2");
    expect(page1.status).toBe(200);
    expect(page1.body.data).toMatchObject({ total: 5, totalPages: 3, periodTotal: "16970.35", periodCount: 4 });
    expect(page1.body.data.items.map((e) => e.reference)).toEqual(["EXP-000004", "EXP-000003"]);
    const page3 = await list("?pageSize=2&page=3");
    expect(page3.body.data.items.map((e) => e.reference)).toEqual(["EXP-000001"]);
    // Totals cover all pages, not just the current one.
    expect(page3.body.data.periodTotal).toBe("16970.35");
  });

  it("searches descriptions (case-insensitive) and references", async () => {
    await seed();
    expect((await list("?q=RENT")).body.data.items.map((e) => e.reference)).toEqual(["EXP-000005", "EXP-000001"]);
    expect((await list("?q=rent")).body.data.periodTotal).toBe("10000.00");
    expect((await list("?q=EXP-000002")).body.data.items.map((e) => e.description)).toEqual(["Electricity bill"]);
    expect((await list("?q=nothing-like-this")).body.data).toMatchObject({ total: 0, periodTotal: "0.00", periodCount: 0 });
  });

  it("filters by category, inclusive date range and status; sorts by amount", async () => {
    await seed();
    expect((await list(`?categoryId=${cat.Rent}`)).body.data).toMatchObject({ total: 2, periodTotal: "10000.00", periodCount: 1 });
    const november = await list("?from=2026-11-01&to=2026-11-30");
    expect(november.body.data).toMatchObject({ total: 4, periodTotal: "16850.25", periodCount: 3 });
    expect((await list("?from=2026-11-30&to=2026-11-30")).body.data.periodTotal).toBe("6000.00");
    expect((await list("?from=2026-12-01")).body.data.periodTotal).toBe("120.10");
    expect((await list("?status=voided")).body.data.items.map((e) => e.reference)).toEqual(["EXP-000005"]);
    expect((await list("?status=voided")).body.data.periodTotal).toBe("0.00");
    expect((await list("?status=recorded")).body.data.total).toBe(4);
    expect((await list("?sort=amount_desc&status=recorded")).body.data.items.map((e) => e.amount)).toEqual(["10000.00", "6000.00", "850.25", "120.10"]);
    expect((await list("?sort=amount_asc")).body.data.items[0]?.amount).toBe("120.10");
    expect((await list("?sort=oldest")).body.data.items[0]?.reference).toBe("EXP-000001");
    // Malformed filters fall back to defaults.
    expect((await list("?from=31-12-2026&status=weird&sort=?")).body.data.total).toBe(5);
  });
});

describe("financial calculations", () => {
  it("net profit = revenue − COGS − valid expenses; purchases and voided expenses are not subtracted", async () => {
    const p = await f.product("EX", { quantity: 20, cost: "100.00", price: "150.00" });
    await f.postPurchase({ purchaseDate: "2026-11-02", items: [{ productId: p.id, quantity: 10, unitCost: "110.00" }] });
    await f.postSale({ saleDate: "2026-11-03", items: [{ productId: p.id, quantity: 2 }] }); // revenue 300, COGS 220
    await record({ amount: "30.10", expenseDate: "2026-11-04" });
    await record({ amount: "19.90", expenseDate: "2026-11-05", categoryId: cat.Electricity });
    const voided = await record({ amount: "1000.00", expenseDate: "2026-11-05" });
    await voidExpense(voided, "Wrong amount", f.state.adminId);

    const totals = await getFinancialTotals(null, null);
    expect(totals).toEqual({
      salesCount: 1,
      revenue: "300.00",
      cogs: "220.00",
      grossProfit: "80.00",
      expensesCount: 2,
      expensesTotal: "50.00",
      netProfit: "30.00",
      purchasesCount: 1,
      purchasesTotal: "1100.00", // reported, never subtracted
    });

    const res = await f.api<Envelope<{ metrics: FinancialMetrics }>>(financialRoute.GET as Handler, "/api/dashboard/financial");
    expect(res.body.data.metrics.allTime).toEqual(totals);
  });

  it("decimal sums are exact (0.10 + 0.20 = 0.30, many small amounts)", async () => {
    await record({ amount: "0.10" });
    await record({ amount: "0.20" });
    expect((await getFinancialTotals(null, null)).expensesTotal).toBe("0.30");
    for (let i = 0; i < 10; i++) await record({ amount: "0.07" });
    const totals = await getFinancialTotals(null, null);
    expect(totals).toMatchObject({ expensesTotal: "1.00", netProfit: "-1.00" });
    expect((await list()).body.data.periodTotal).toBe("1.00");
  });

  it("Addis Ababa day boundaries: an expense counts as today only from 00:00 local time (21:00 UTC)", async () => {
    await record({ amount: "40.00", expenseDate: "2026-03-01" });
    await record({ amount: "60.00", expenseDate: "2026-02-28" });

    const beforeMidnight = await getFinancialMetrics(new Date("2026-02-28T20:59:59Z")); // 23:59:59 on 28 Feb in Addis
    expect(beforeMidnight.businessDate).toBe("2026-02-28");
    expect(beforeMidnight.today).toMatchObject({ expensesTotal: "60.00", expensesCount: 1 });

    const afterMidnight = await getFinancialMetrics(new Date("2026-02-28T21:00:00Z")); // 00:00 on 1 Mar in Addis
    expect(afterMidnight.businessDate).toBe("2026-03-01");
    expect(afterMidnight.today).toMatchObject({ expensesTotal: "40.00", expensesCount: 1 });
  });

  it("monthly totals use the Addis Ababa business month", async () => {
    await record({ amount: "100.00", expenseDate: "2026-02-27" });
    await record({ amount: "5.00", expenseDate: "2026-03-01" });
    await record({ amount: "7.00", expenseDate: "2026-03-31" });
    const voided = await record({ amount: "500.00", expenseDate: "2026-03-15" });
    await voidExpense(voided, "Duplicate", f.state.adminId);

    const endOfMarch = await getFinancialMetrics(new Date("2026-03-31T20:00:00Z")); // 23:00 on 31 Mar in Addis
    expect(endOfMarch.monthStart).toBe("2026-03-01");
    expect(endOfMarch.thisMonth).toMatchObject({ expensesTotal: "12.00", expensesCount: 2, netProfit: "-12.00" });

    const startOfApril = await getFinancialMetrics(new Date("2026-03-31T21:00:00Z")); // 00:00 on 1 Apr in Addis
    expect(startOfApril.monthStart).toBe("2026-04-01");
    expect(startOfApril.thisMonth).toMatchObject({ expensesTotal: "0.00", expensesCount: 0 });
    expect(startOfApril.allTime).toMatchObject({ expensesTotal: "112.00", expensesCount: 3 });
  });
});

describe("expense categories", () => {
  it("lists categories with usage counts and archives/reactivates them", async () => {
    await record({ categoryId: cat.Rent });
    const listRes = await f.api<Envelope<ExpenseCategoryDto[]>>(categoriesRoute.GET as Handler, "/api/expense-categories");
    expect(listRes.body.data.find((c) => c.name === "Rent")).toMatchObject({ isActive: true, expenseCount: 1 });

    const id = cat.Rent as string;
    const archive = await f.api<Envelope<ExpenseCategoryDto>>(categoryStatusRoute.PUT as Handler, `/api/expense-categories/${id}/status`, {
      method: "PUT",
      body: { isActive: false },
      params: { id },
    });
    expect(archive.body.data).toMatchObject({ isActive: false, expenseCount: 1 });
    expect((await postExpense(validBody({ categoryId: id }))).status).toBe(422);
    // Existing expenses keep the archived category and stay in totals.
    expect((await getFinancialTotals(null, null)).expensesTotal).toBe("15000.00");

    await f.api(categoryStatusRoute.PUT as Handler, `/api/expense-categories/${id}/status`, { method: "PUT", body: { isActive: true }, params: { id } });
    expect((await postExpense(validBody({ categoryId: id }))).status).toBe(201);
  });
});

describe("security", () => {
  it("every expense endpoint requires a session (401) and changes nothing", async () => {
    const id = await record();
    const calls = [
      f.api<ErrorEnvelope>(expensesRoute.GET as Handler, "/api/expenses", { noAuth: true }),
      postExpense(validBody(), { noAuth: true }),
      f.api<ErrorEnvelope>(expenseItemRoute.GET as Handler, `/api/expenses/${id}`, { params: { id }, noAuth: true }),
      patchExpense(id, { amount: "1.00" }, { noAuth: true }),
      voidRequest(id, "Nope", { noAuth: true }),
      f.api<ErrorEnvelope>(categoriesRoute.GET as Handler, "/api/expense-categories", { noAuth: true }),
      f.api<ErrorEnvelope>(categoryStatusRoute.PUT as Handler, `/api/expense-categories/${cat.Rent}/status`, {
        method: "PUT",
        body: { isActive: false },
        params: { id: cat.Rent as string },
        noAuth: true,
      }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHENTICATED");
    }
    const row = await getDb().expense.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ voidedAt: null });
    expect(row.amount.toFixed(2)).toBe("15000.00");
    expect(await getDb().expense.count()).toBe(1);
  });

  it("rejects cross-origin writes (CSRF) even with a valid session", async () => {
    const id = await record();
    const evil = { origin: "https://evil.example" };
    const results = await Promise.all([postExpense(validBody(), evil), patchExpense(id, { amount: "1.00" }, evil), voidRequest(id, "Nope", evil)]);
    expect(results.map((r) => r.status)).toEqual([403, 403, 403]);
    expect(results.every((r) => r.body.error.code === "CSRF_REJECTED")).toBe(true);
    expect(await getDb().expense.count()).toBe(1);
    expect((await getDb().expense.findUniqueOrThrow({ where: { id } })).voidedAt).toBeNull();
  });

  it("rejects non-JSON and malformed bodies with the standard error shape", async () => {
    const { apiRequest } = await import("./helpers");
    const textBody = await expensesRoute.POST(
      apiRequest("/api/expenses", { cookie: f.state.cookie, headers: { "content-type": "text/plain" }, body: "amount=5" }),
      undefined as never,
    );
    expect(textBody.status).toBe(415);
    const broken = await expensesRoute.POST(
      new Request("http://localhost:3000/api/expenses", {
        method: "POST",
        headers: { origin: "http://localhost:3000", cookie: f.state.cookie, "content-type": "application/json" },
        body: "{not json",
      }),
      undefined as never,
    );
    expect(broken.status).toBe(400);
    expect(await broken.json()).toEqual({ error: { code: "INVALID_JSON", message: "Request body is not valid JSON." } });
  });

  it("detail and void use 404 for unknown or malformed ids and never leak internals", async () => {
    for (const id of ["cnonexistentexpense000000", "../../etc", "x"]) {
      const res = await f.api<ErrorEnvelope>(expenseItemRoute.GET as Handler, `/api/expenses/${id}`, { params: { id } });
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toMatch(/prisma|postgres|SELECT/i);
    }
  });

  it("expenses have no DELETE endpoint", () => {
    for (const mod of [expensesRoute, expenseItemRoute, expenseVoidRoute]) {
      expect(Object.keys(mod)).not.toContain("DELETE");
    }
  });
});
