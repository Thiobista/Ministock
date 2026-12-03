import type { PaymentMethod, Prisma } from "@/generated/prisma/client";
import { EXPENSE_PREFIX, formatReference, parseReferenceNumber } from "@/lib/references";
import type { ExpenseCreateInput, ExpenseListQuery, ExpenseUpdateInput } from "@/lib/validation/expenses";
import type { DbClient } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { isUniqueViolation } from "@/server/db-errors";
import { conflict, fieldError, notFound } from "@/server/http/errors";
import { type Page, pageArgs, toPage } from "@/server/pagination";
import { dateRange, fromDateColumn, toDateColumn } from "@/server/transactions/shared";

/**
 * Operating expenses.
 *
 * - Amounts are Decimal(12,2) > 0, parsed from exact decimal strings and summed
 *   by PostgreSQL in `numeric`; JavaScript numbers are never used for money.
 * - Only ACTIVE categories can be chosen for new expenses or when changing an
 *   expense's category (the category row is locked FOR SHARE, so archiving a
 *   category cannot race with recording an expense against it).
 * - Edits keep a change history: the previous values are stored as an
 *   ExpenseRevision in the same transaction.
 * - Expenses are never deleted. Voiding keeps the record, stores when, by whom
 *   and why, and excludes it from every total. A voided expense can no longer
 *   be edited or voided again (also enforced by a database trigger).
 * - Recording an expense never touches products or stock.
 */

export type ExpenseStatus = "RECORDED" | "VOIDED";

export interface ExpenseDto {
  id: string;
  number: number;
  reference: string;
  categoryId: string;
  categoryName: string;
  /** Decimal string, e.g. "1250.00". */
  amount: string;
  description: string;
  /** Business date "YYYY-MM-DD". */
  expenseDate: string;
  paymentMethod: PaymentMethod;
  status: ExpenseStatus;
  voidedAt: string | null;
  voidReason: string | null;
  voidedBy: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseRevisionDto {
  id: string;
  categoryName: string;
  amount: string;
  description: string;
  expenseDate: string;
  paymentMethod: PaymentMethod;
  changedBy: string | null;
  changedAt: string;
}

export interface ExpenseDetailDto extends ExpenseDto {
  /** Previous versions, newest first (values BEFORE each edit). */
  revisions: ExpenseRevisionDto[];
}

export interface ExpensePage extends Page<ExpenseDto> {
  /** Σ amount of the RECORDED (not voided) expenses matching the filters (all pages). */
  periodTotal: string;
  /** Number of RECORDED expenses matching the filters. */
  periodCount: number;
}

export interface ExpenseCreateResult {
  expense: ExpenseDto;
  /** True when this clientRequestId had already been recorded; nothing new was stored. */
  replayed: boolean;
}

export const expenseSelect = {
  id: true,
  number: true,
  categoryId: true,
  amount: true,
  description: true,
  expenseDate: true,
  paymentMethod: true,
  voidedAt: true,
  voidReason: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { name: true } },
  createdBy: { select: { email: true } },
  updatedBy: { select: { email: true } },
  voidedBy: { select: { email: true } },
} satisfies Prisma.ExpenseSelect;

const select = expenseSelect;

const detailSelect = {
  ...select,
  revisions: {
    select: {
      id: true,
      amount: true,
      description: true,
      expenseDate: true,
      paymentMethod: true,
      changedAt: true,
      category: { select: { name: true } },
      changedBy: { select: { email: true } },
    },
    orderBy: [{ changedAt: "desc" }, { id: "desc" }],
  },
} satisfies Prisma.ExpenseSelect;

export function toExpenseDto(row: Prisma.ExpenseGetPayload<{ select: typeof expenseSelect }>): ExpenseDto {
  return {
    id: row.id,
    number: row.number,
    reference: formatReference(EXPENSE_PREFIX, row.number),
    categoryId: row.categoryId,
    categoryName: row.category.name,
    amount: row.amount.toFixed(2),
    description: row.description,
    expenseDate: fromDateColumn(row.expenseDate),
    paymentMethod: row.paymentMethod,
    status: row.voidedAt ? "VOIDED" : "RECORDED",
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    voidedBy: row.voidedBy?.email ?? null,
    createdBy: row.createdBy?.email ?? null,
    updatedBy: row.updatedBy?.email ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDetail(row: Prisma.ExpenseGetPayload<{ select: typeof detailSelect }>): ExpenseDetailDto {
  return {
    ...toExpenseDto(row),
    revisions: row.revisions.map((r) => ({
      id: r.id,
      categoryName: r.category.name,
      amount: r.amount.toFixed(2),
      description: r.description,
      expenseDate: fromDateColumn(r.expenseDate),
      paymentMethod: r.paymentMethod,
      changedBy: r.changedBy?.email ?? null,
      changedAt: r.changedAt.toISOString(),
    })),
  };
}

/** Locks the category row (FOR SHARE) and requires it to exist and be active. */
async function lockActiveExpenseCategory(tx: DbClient, categoryId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ isActive: boolean }[]>`
    SELECT "isActive" FROM "ExpenseCategory" WHERE "id" = ${categoryId} FOR SHARE`;
  const row = rows[0];
  if (!row) throw fieldError("CATEGORY_NOT_FOUND", "The selected category does not exist.", { categoryId: ["Select an existing category."] });
  if (!row.isActive) {
    throw fieldError("CATEGORY_INACTIVE", "The selected category is archived.", {
      categoryId: ["This category is archived. Choose an active category or reactivate it first."],
    });
  }
}

export async function createExpense(input: ExpenseCreateInput, actorId: string): Promise<ExpenseCreateResult> {
  const replay = await findByRequestId(input.clientRequestId);
  if (replay) return { expense: replay, replayed: true };

  try {
    const row = await getDb().$transaction(async (tx) => {
      await lockActiveExpenseCategory(tx, input.categoryId);
      return tx.expense.create({
        data: {
          categoryId: input.categoryId,
          amount: input.amount,
          description: input.description,
          expenseDate: toDateColumn(input.expenseDate),
          paymentMethod: input.paymentMethod,
          clientRequestId: input.clientRequestId,
          createdById: actorId,
        },
        select,
      });
    });
    return { expense: toExpenseDto(row), replayed: false };
  } catch (error) {
    if (isUniqueViolation(error, "Expense_clientRequestId_key")) {
      const winner = await findByRequestId(input.clientRequestId);
      if (winner) return { expense: winner, replayed: true };
    }
    throw error;
  }
}

async function findByRequestId(clientRequestId: string): Promise<ExpenseDto | null> {
  const row = await getDb().expense.findUnique({ where: { clientRequestId }, select });
  return row ? toExpenseDto(row) : null;
}

export async function getExpense(id: string): Promise<ExpenseDetailDto> {
  const row = await getDb().expense.findUnique({ where: { id }, select: detailSelect });
  if (!row) throw notFound("Expense");
  return toDetail(row);
}

interface LockedExpense {
  categoryId: string;
  amount: string;
  description: string;
  /** "YYYY-MM-DD" */
  expenseDate: string;
  paymentMethod: PaymentMethod;
  voidedAt: Date | null;
}

async function lockExpense(tx: DbClient, id: string): Promise<LockedExpense> {
  const rows = await tx.$queryRaw<LockedExpense[]>`
    SELECT "categoryId", "amount"::text AS "amount", "description", "expenseDate"::text AS "expenseDate", "paymentMethod"::text AS "paymentMethod", "voidedAt"
      FROM "Expense" WHERE "id" = ${id} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw notFound("Expense");
  return row;
}

const voidedConflict = () =>
  conflict("EXPENSE_VOIDED", "This expense has been voided. Voided expenses cannot be changed.");

/**
 * Updates the editable fields. The expense row is locked, the previous values
 * are stored as a revision, then the new values are written, all in one
 * transaction. An update that changes nothing stores nothing.
 */
export async function updateExpense(id: string, input: ExpenseUpdateInput, actorId: string): Promise<ExpenseDetailDto> {
  await getDb().$transaction(async (tx) => {
    const current = await lockExpense(tx, id);
    if (current.voidedAt) throw voidedConflict();

    const next = {
      categoryId: input.categoryId ?? current.categoryId,
      amount: input.amount ?? current.amount,
      description: input.description ?? current.description,
      expenseDate: input.expenseDate ?? current.expenseDate,
      paymentMethod: input.paymentMethod ?? current.paymentMethod,
    };
    const changed =
      next.categoryId !== current.categoryId ||
      next.amount !== current.amount ||
      next.description !== current.description ||
      next.expenseDate !== current.expenseDate ||
      next.paymentMethod !== current.paymentMethod;
    if (!changed) return;

    // Keeping an archived category is allowed; switching TO one is not.
    if (next.categoryId !== current.categoryId) await lockActiveExpenseCategory(tx, next.categoryId);

    await tx.expenseRevision.create({
      data: {
        expenseId: id,
        categoryId: current.categoryId,
        amount: current.amount,
        description: current.description,
        expenseDate: toDateColumn(current.expenseDate),
        paymentMethod: current.paymentMethod,
        changedById: actorId,
      },
    });
    await tx.expense.update({
      where: { id },
      data: {
        categoryId: next.categoryId,
        amount: next.amount,
        description: next.description,
        expenseDate: toDateColumn(next.expenseDate),
        paymentMethod: next.paymentMethod,
        updatedById: actorId,
      },
    });
  });
  return getExpense(id);
}

/**
 * Voids an expense: one guarded UPDATE that only matches a not-yet-voided row,
 * so two simultaneous void requests cannot both succeed.
 */
export async function voidExpense(id: string, reason: string, actorId: string): Promise<ExpenseDetailDto> {
  const updated = await getDb().$executeRaw`
    UPDATE "Expense"
       SET "voidedAt" = now(), "voidReason" = ${reason}, "voidedById" = ${actorId}, "updatedAt" = now()
     WHERE "id" = ${id} AND "voidedAt" IS NULL`;
  if (updated === 0) {
    const exists = await getDb().expense.findUnique({ where: { id }, select: { voidedAt: true } });
    if (!exists) throw notFound("Expense");
    throw conflict("EXPENSE_ALREADY_VOIDED", "This expense has already been voided.");
  }
  return getExpense(id);
}

export const EXPENSE_ORDER_BY: Record<ExpenseListQuery["sort"], Prisma.ExpenseOrderByWithRelationInput[]> = {
  newest: [{ expenseDate: "desc" }, { number: "desc" }],
  oldest: [{ expenseDate: "asc" }, { number: "asc" }],
  amount_desc: [{ amount: "desc" }, { number: "desc" }],
  amount_asc: [{ amount: "asc" }, { number: "asc" }],
};

/** Filters shared by the expense history and the expense report. */
export interface ExpenseFilters {
  q?: string;
  categoryId?: string;
  paymentMethod?: PaymentMethod;
  from?: string;
  to?: string;
  status: "all" | "recorded" | "voided";
}

export function expenseListWhere(query: ExpenseFilters): Prisma.ExpenseWhereInput {
  const expenseDate = dateRange(query.from, query.to);
  const reference = query.q ? parseReferenceNumber(EXPENSE_PREFIX, query.q) : null;
  return {
    ...(query.q
      ? {
          OR: [
            { description: { contains: query.q, mode: "insensitive" } },
            ...(reference ? [{ number: reference }] : []),
          ],
        }
      : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
    ...(expenseDate ? { expenseDate } : {}),
    ...(query.status === "recorded" ? { voidedAt: null } : query.status === "voided" ? { voidedAt: { not: null } } : {}),
  };
}

export async function listExpenses(query: ExpenseListQuery): Promise<ExpensePage> {
  const where = expenseListWhere(query);
  const db = getDb();
  const [rows, total, sums] = await Promise.all([
    db.expense.findMany({ where, select, orderBy: EXPENSE_ORDER_BY[query.sort], ...pageArgs(query.page, query.pageSize) }),
    db.expense.count({ where }),
    // Voided expenses never count toward totals, whatever the status filter.
    db.expense.aggregate({ where: { AND: [where, { voidedAt: null }] }, _sum: { amount: true }, _count: { _all: true } }),
  ]);
  return {
    ...toPage(rows.map(toExpenseDto), total, query.page, query.pageSize),
    periodTotal: sums._sum.amount ? sums._sum.amount.toFixed(2) : "0.00",
    periodCount: sums._count._all,
  };
}

export async function getRecentExpenses(limit = 5): Promise<ExpenseDto[]> {
  const rows = await getDb().expense.findMany({
    where: { voidedAt: null },
    select,
    orderBy: EXPENSE_ORDER_BY.newest,
    take: limit,
  });
  return rows.map(toExpenseDto);
}
