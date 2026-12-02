import { getDb } from "@/server/db";
import { notFound } from "@/server/http/errors";

/**
 * Expense categories are reference data seeded by `pnpm db:seed` (Rent,
 * Electricity, Water, Salary, Transport, Maintenance, Other). They are never
 * deleted: archiving one keeps it on existing expenses but removes it from the
 * choices for new expenses.
 */

export interface ExpenseCategoryDto {
  id: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
  /** Number of expenses (including voided) using this category. */
  expenseCount: number;
}

export async function listExpenseCategories(): Promise<ExpenseCategoryDto[]> {
  const rows = await getDb().expenseCategory.findMany({
    select: { id: true, name: true, isActive: true, isDefault: true, _count: { select: { expenses: true } } },
    orderBy: { name: "asc" },
  });
  return rows.map(({ _count, ...row }) => ({ ...row, expenseCount: _count.expenses }));
}

/** All categories (archived ones flagged) for filters and for editing an expense that keeps its archived category. */
export async function listExpenseCategoryOptions(): Promise<{ id: string; name: string; isActive: boolean }[]> {
  return getDb().expenseCategory.findMany({ select: { id: true, name: true, isActive: true }, orderBy: { name: "asc" } });
}

/**
 * Archive or reactivate. Archiving updates the row (exclusive lock), which
 * waits for any expense being recorded against it (FOR SHARE) and vice versa.
 */
export async function setExpenseCategoryActive(id: string, isActive: boolean): Promise<ExpenseCategoryDto> {
  const updated = await getDb().expenseCategory.updateMany({ where: { id }, data: { isActive } });
  if (updated.count === 0) throw notFound("Expense category");
  const row = (await listExpenseCategories()).find((c) => c.id === id);
  if (!row) throw notFound("Expense category");
  return row;
}
