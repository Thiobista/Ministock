import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { loadByIdOr404 } from "@/components/transaction-detail";
import { PageHeader } from "@/components/ui/display";
import { businessToday } from "@/lib/dates";
import { requireAdmin } from "@/server/auth/current-admin";
import { listExpenseCategoryOptions } from "@/server/expenses/categories";
import { getExpense } from "@/server/expenses/expenses";
import { ExpenseForm } from "../../expense-form";

export const metadata: Metadata = { title: "Edit expense" };

export default async function EditExpensePage({ params }: PageProps<"/expenses/[id]/edit">) {
  await requireAdmin();
  const [expense, categories] = await Promise.all([loadByIdOr404(params, getExpense), listExpenseCategoryOptions()]);
  // Voided expenses are read-only (the API refuses edits as well).
  if (expense.status === "VOIDED") redirect(`/expenses/${expense.id}`);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/expenses" className="hover:underline">
          Expenses
        </Link>{" "}
        /{" "}
        <Link href={`/expenses/${expense.id}`} className="hover:underline">
          {expense.reference}
        </Link>{" "}
        / <span className="text-slate-900">Edit</span>
      </nav>
      <PageHeader title={`Edit ${expense.reference}`} description="Corrections are recorded: the previous values stay in the change history." />
      <ExpenseForm categories={categories} today={businessToday()} expense={expense} />
    </div>
  );
}
