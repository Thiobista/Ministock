import type { Metadata } from "next";
import Link from "next/link";
import { StatusToggle } from "@/components/status-toggle";
import { ActiveBadge, EmptyState, PageHeader } from "@/components/ui/display";
import { table } from "@/components/ui/styles";
import { formatQuantity } from "@/lib/money";
import { requireAdmin } from "@/server/auth/current-admin";
import { listExpenseCategories } from "@/server/expenses/categories";

export const metadata: Metadata = { title: "Expense categories" };

export default async function ExpenseCategoriesPage() {
  await requireAdmin();
  const categories = await listExpenseCategories();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/expenses" className="hover:underline">
          Expenses
        </Link>{" "}
        / <span className="text-slate-900">Categories</span>
      </nav>
      <PageHeader
        title="Expense categories"
        description="Archived categories stay on the expenses that use them but cannot be chosen for new expenses."
      />
      {categories.length === 0 ? (
        <EmptyState title="No expense categories">
          Run <code className="font-mono">pnpm db:seed</code> to create the default categories.
        </EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Category</th>
                <th scope="col" className={table.thRight}>Expenses</th>
                <th scope="col" className={table.th}>Status</th>
                <th scope="col" className={table.thRight}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {categories.map((c) => (
                <tr key={c.id}>
                  <td className={`${table.td} font-medium text-slate-900`}>
                    <Link href={`/expenses?categoryId=${c.id}`} className="hover:underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className={table.tdRight}>{formatQuantity(c.expenseCount)}</td>
                  <td className={table.td}>
                    <ActiveBadge isActive={c.isActive} />
                  </td>
                  <td className={table.tdRight}>
                    <StatusToggle
                      endpoint={`/api/expense-categories/${c.id}/status`}
                      isActive={c.isActive}
                      entityLabel="Category"
                      name={c.name}
                      archiveNote="Existing expenses keep this category and stay in all totals."
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
