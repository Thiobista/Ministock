import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { businessToday } from "@/lib/dates";
import { requireAdmin } from "@/server/auth/current-admin";
import { listExpenseCategoryOptions } from "@/server/expenses/categories";
import { ExpenseForm } from "../expense-form";

export const metadata: Metadata = { title: "New expense" };

export default async function NewExpensePage() {
  await requireAdmin();
  const categories = await listExpenseCategoryOptions();
  const hasActive = categories.some((c) => c.isActive);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/expenses" className="hover:underline">
          Expenses
        </Link>{" "}
        / <span className="text-slate-900">New expense</span>
      </nav>
      <PageHeader
        title="New expense"
        description="Record an operating expense such as rent, salary or utilities. Stock bought for resale is recorded as a purchase instead."
      />
      {hasActive ? (
        <ExpenseForm categories={categories} today={businessToday()} />
      ) : (
        <EmptyState title="No active expense categories">
          Run <code className="font-mono">pnpm db:seed</code> to create the default categories, or{" "}
          <Link href="/expenses/categories" className="underline">
            reactivate a category
          </Link>
          .
        </EmptyState>
      )}
    </div>
  );
}
