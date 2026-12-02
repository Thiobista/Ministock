import type { Metadata } from "next";
import Link from "next/link";
import { DetailItem, loadByIdOr404, StatCard } from "@/components/transaction-detail";
import { button, card, table } from "@/components/ui/styles";
import { formatBusinessDate, formatBusinessDateTime } from "@/lib/dates";
import { formatAmount, formatMoney } from "@/lib/money";
import { requireAdmin } from "@/server/auth/current-admin";
import { getExpense } from "@/server/expenses/expenses";
import { ExpenseStatusBadge, paymentMethodLabel } from "../expense-badges";
import { VoidExpenseDialog } from "./void-expense-dialog";

export const metadata: Metadata = { title: "Expense" };

export default async function ExpenseDetailPage({ params }: PageProps<"/expenses/[id]">) {
  await requireAdmin();
  const expense = await loadByIdOr404(params, getExpense);
  const voided = expense.status === "VOIDED";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/expenses" className="hover:underline">
          Expenses
        </Link>{" "}
        / <span className="text-slate-900">{expense.reference}</span>
      </nav>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
            <span className="font-mono">{expense.reference}</span>
            <ExpenseStatusBadge status={expense.status} />
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {expense.categoryName} · {formatBusinessDate(expense.expenseDate)}
          </p>
        </div>
        {!voided && (
          <div className="flex flex-wrap gap-2">
            <Link href={`/expenses/${expense.id}/edit`} className={button.secondary}>
              Edit
            </Link>
            <VoidExpenseDialog expense={expense} />
          </div>
        )}
      </div>

      {voided && (
        <div role="status" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <p className="font-medium">This expense was voided and is excluded from all totals.</p>
          <p className="mt-1">
            Voided {expense.voidedAt ? formatBusinessDateTime(new Date(expense.voidedAt)) : ""}
            {expense.voidedBy ? ` by ${expense.voidedBy}` : ""}. Reason: {expense.voidReason}
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={voided ? "Amount (voided)" : "Amount"} value={formatMoney(expense.amount)} />
        <StatCard label="Category" value={expense.categoryName} />
        <StatCard label="Payment method" value={paymentMethodLabel(expense.paymentMethod)} />
      </div>

      <section className={`${card} p-5`} aria-labelledby="details-heading">
        <h2 id="details-heading" className="text-sm font-medium text-slate-500">
          Details
        </h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2">
            <DetailItem label="Description">{expense.description}</DetailItem>
          </div>
          <DetailItem label="Expense date">{formatBusinessDate(expense.expenseDate)}</DetailItem>
          <DetailItem label="Status">{voided ? "Voided" : "Recorded"}</DetailItem>
          <DetailItem label="Recorded">
            {formatBusinessDateTime(new Date(expense.createdAt))}
            {expense.createdBy ? ` by ${expense.createdBy}` : ""}
          </DetailItem>
          <DetailItem label="Last changed">
            {formatBusinessDateTime(new Date(expense.updatedAt))}
            {expense.updatedBy ? ` by ${expense.updatedBy}` : ""}
          </DetailItem>
        </dl>
      </section>

      <section className="space-y-3" aria-labelledby="history-heading">
        <div>
          <h2 id="history-heading" className="text-lg font-semibold">
            Change history
          </h2>
          <p className="text-sm text-slate-600">Values before each edit, newest first. History entries cannot be changed.</p>
        </div>
        {expense.revisions.length === 0 ? (
          <p className={`${card} px-4 py-3 text-sm text-slate-600`}>This expense has not been edited.</p>
        ) : (
          <div className={table.wrapper}>
            <table className={table.table}>
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className={table.th}>Changed</th>
                  <th scope="col" className={table.th}>Previous description</th>
                  <th scope="col" className={table.th}>Category</th>
                  <th scope="col" className={table.th}>Date</th>
                  <th scope="col" className={table.th}>Payment</th>
                  <th scope="col" className={table.thRight}>Amount (ETB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expense.revisions.map((r) => (
                  <tr key={r.id}>
                    <td className={`${table.td} whitespace-nowrap`}>
                      {formatBusinessDateTime(new Date(r.changedAt))}
                      {r.changedBy && <div className="text-xs text-slate-500">{r.changedBy}</div>}
                    </td>
                    <td className={`${table.td} max-w-xs`}>{r.description}</td>
                    <td className={table.td}>{r.categoryName}</td>
                    <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(r.expenseDate)}</td>
                    <td className={table.td}>{paymentMethodLabel(r.paymentMethod)}</td>
                    <td className={table.tdRight}>{formatAmount(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
