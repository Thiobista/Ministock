import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/display";
import { FilterBar, FilterDate, FilterSearch, FilterSelect } from "@/components/ui/filter-bar";
import { button, card, table } from "@/components/ui/styles";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { expenseListQuerySchema } from "@/lib/validation/expenses";
import { requireAdmin } from "@/server/auth/current-admin";
import { listExpenseCategoryOptions } from "@/server/expenses/categories";
import { listExpenses } from "@/server/expenses/expenses";
import { ExpenseStatusBadge, paymentMethodLabel } from "./expense-badges";

export const metadata: Metadata = { title: "Expenses" };

const STATUS_OPTIONS = [
  { value: "all", label: "All" },
  { value: "recorded", label: "Recorded" },
  { value: "voided", label: "Voided" },
];

const SORT_OPTIONS = [
  { value: "newest", label: "Date (newest first)" },
  { value: "oldest", label: "Date (oldest first)" },
  { value: "amount_desc", label: "Amount (highest first)" },
  { value: "amount_asc", label: "Amount (lowest first)" },
];

export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  await requireAdmin();
  const query = expenseListQuerySchema.parse(firstValues(await searchParams));
  const [result, categories] = await Promise.all([listExpenses(query), listExpenseCategoryOptions()]);
  const hasFilters = Boolean(query.q || query.categoryId || query.from || query.to) || query.status !== "all" || query.sort !== "newest";
  const periodLabel =
    query.from && query.to
      ? `${formatBusinessDate(query.from)} – ${formatBusinessDate(query.to)}`
      : query.from
        ? `from ${formatBusinessDate(query.from)}`
        : query.to
          ? `up to ${formatBusinessDate(query.to)}`
          : "all dates";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Expenses"
        description="Operating expenses reduce net profit. Voided expenses are kept for the record but excluded from every total."
        actions={
          <>
            <Link href="/expenses/categories" className={button.secondary}>
              Categories
            </Link>
            <Link href="/expenses/new" className={button.primary}>
              New expense
            </Link>
          </>
        }
      />

      <FilterBar action="/expenses" hasFilters={hasFilters}>
        <FilterSearch defaultValue={query.q} placeholder="Description or EXP-000012" />
        <FilterSelect
          id="filter-category"
          name="categoryId"
          label="Category"
          defaultValue={query.categoryId ?? ""}
          options={[
            { value: "", label: "All categories" },
            ...categories.map((c) => ({ value: c.id, label: c.isActive ? c.name : `${c.name} (archived)` })),
          ]}
        />
        <FilterDate id="filter-from" name="from" label="From" defaultValue={query.from} />
        <FilterDate id="filter-to" name="to" label="To" defaultValue={query.to} />
        <FilterSelect id="filter-status" name="status" label="Status" defaultValue={query.status} options={STATUS_OPTIONS} />
        <FilterSelect id="filter-sort" name="sort" label="Sort by" defaultValue={query.sort} options={SORT_OPTIONS} />
      </FilterBar>

      <section className={`${card} flex flex-col gap-1 p-4 sm:flex-row sm:items-baseline sm:justify-between`} aria-label="Total for the selected period">
        <p className="text-sm text-slate-600">
          Total expenses, {periodLabel}
          {hasFilters ? " (matching the filters)" : ""}. Voided expenses are not included.
        </p>
        <p className="text-xl font-semibold tabular-nums text-slate-900">
          {formatMoney(result.periodTotal)}{" "}
          <span className="text-sm font-normal text-slate-500">
            · {formatQuantity(result.periodCount)} expense{result.periodCount === 1 ? "" : "s"}
          </span>
        </p>
      </section>

      {result.items.length === 0 ? (
        <EmptyState title={hasFilters ? "No expenses match your filters" : "No expenses yet"}>
          {hasFilters ? (
            "Try a different search, category or date range."
          ) : (
            <Link href="/expenses/new" className="underline">
              Record your first expense
            </Link>
          )}
        </EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Date</th>
                <th scope="col" className={table.th}>Description</th>
                <th scope="col" className={table.th}>Category</th>
                <th scope="col" className={table.th}>Payment</th>
                <th scope="col" className={table.thRight}>Amount (ETB)</th>
                <th scope="col" className={table.th}>Status</th>
                <th scope="col" className={table.thRight}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.items.map((e) => {
                const voided = e.status === "VOIDED";
                return (
                  <tr key={e.id} className={voided ? "bg-slate-50 text-slate-500" : undefined}>
                    <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(e.expenseDate)}</td>
                    <td className={`${table.td} max-w-xs`}>
                      <Link href={`/expenses/${e.id}`} className={`font-medium hover:underline ${voided ? "text-slate-500 line-through" : "text-slate-900"}`}>
                        {e.description}
                      </Link>
                      <div className="font-mono text-xs text-slate-500">{e.reference}</div>
                    </td>
                    <td className={table.td}>{e.categoryName}</td>
                    <td className={`${table.td} whitespace-nowrap`}>{paymentMethodLabel(e.paymentMethod)}</td>
                    <td className={`${table.tdRight} font-medium ${voided ? "text-slate-400 line-through" : "text-slate-900"}`}>{formatAmount(e.amount)}</td>
                    <td className={table.td}>
                      <ExpenseStatusBadge status={e.status} />
                    </td>
                    <td className={`${table.tdRight} whitespace-nowrap`}>
                      <span className="inline-flex gap-2">
                        <Link href={`/expenses/${e.id}`} className={button.small}>
                          View
                        </Link>
                        {!voided && (
                          <Link href={`/expenses/${e.id}/edit`} className={button.small}>
                            Edit
                          </Link>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        basePath="/expenses"
        params={{
          q: query.q,
          categoryId: query.categoryId,
          from: query.from,
          to: query.to,
          status: query.status === "all" ? undefined : query.status,
          sort: query.sort === "newest" ? undefined : query.sort,
        }}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
      />
    </div>
  );
}
