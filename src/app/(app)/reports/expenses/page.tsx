import type { Metadata } from "next";
import Link from "next/link";
import {
  BreakdownBars,
  FilterProblems,
  hasReportFilters,
  paginationParams,
  parseReportParams,
  PeriodFields,
  ReportHeader,
  SummaryCard,
} from "@/components/reports/report-ui";
import { EmptyState, Pagination } from "@/components/ui/display";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/ui/filter-bar";
import { table } from "@/components/ui/styles";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/validation/expenses";
import { expenseReportQuerySchema } from "@/lib/validation/reports";
import { requireAdmin } from "@/server/auth/current-admin";
import { listExpenseCategoryOptions } from "@/server/expenses/categories";
import { getExpenseReport } from "@/server/reports/expenses";
import { ExpenseStatusBadge } from "../../expenses/expense-badges";

export const metadata: Metadata = { title: "Expense report" };

const SORTS = [
  { value: "newest", label: "Date (newest first)" },
  { value: "oldest", label: "Date (oldest first)" },
  { value: "amount_desc", label: "Amount (highest first)" },
  { value: "amount_asc", label: "Amount (lowest first)" },
];

const STATUSES = [
  { value: "recorded", label: "Valid expenses" },
  { value: "voided", label: "Voided only" },
  { value: "all", label: "All (incl. voided)" },
];

export default async function ExpenseReportPage({ searchParams }: PageProps<"/reports/expenses">) {
  await requireAdmin();
  const params = firstValues(await searchParams);
  const { query, problems, exportQuery } = parseReportParams(expenseReportQuerySchema, params);
  const [report, categories] = await Promise.all([getExpenseReport(query), listExpenseCategoryOptions()]);
  const s = report.summary;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ReportHeader report="expenses" range={report.range} exportQuery={exportQuery}>
        Totals and breakdowns include valid expenses only; voided expenses never count. Use the status filter to inspect voided ones.
      </ReportHeader>
      <FilterProblems problems={problems} />

      <FilterBar action="/reports/expenses" hasFilters={hasReportFilters(params)}>
        <PeriodFields range={report.range} />
        <FilterSearch defaultValue={query.q} placeholder="Description or EXP-000012" />
        <FilterSelect
          id="filter-category"
          name="categoryId"
          label="Category"
          defaultValue={query.categoryId ?? ""}
          options={[{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c.id, label: c.isActive ? c.name : `${c.name} (archived)` }))]}
        />
        <FilterSelect
          id="filter-method"
          name="paymentMethod"
          label="Payment method"
          defaultValue={query.paymentMethod ?? ""}
          options={[{ value: "", label: "All methods" }, ...PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))]}
        />
        <FilterSelect id="filter-status" name="status" label="Rows" defaultValue={query.status} options={STATUSES} />
        <FilterSelect id="filter-sort" name="sort" label="Sort by" defaultValue={query.sort} options={SORTS} />
      </FilterBar>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Total valid expenses" value={formatMoney(s.totalAmount)} />
        <SummaryCard label="Number of expenses" value={formatQuantity(s.expenseCount)} />
        <SummaryCard label="Average expense" value={formatMoney(s.averageAmount)} />
        <SummaryCard label="Voided (excluded)" value={formatMoney(s.voidedAmount)} hint={`${formatQuantity(s.voidedCount)} voided expense${s.voidedCount === 1 ? "" : "s"}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownBars title="By category" lines={s.byCategory} empty="No valid expenses in this period." />
        <BreakdownBars title="By payment method" lines={s.byPaymentMethod} empty="No valid expenses in this period." />
      </div>

      {report.rows.items.length === 0 ? (
        <EmptyState title="No expenses match">Try another period, status or filter.</EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Reference</th>
                <th scope="col" className={table.th}>Date</th>
                <th scope="col" className={table.th}>Description</th>
                <th scope="col" className={table.th}>Category</th>
                <th scope="col" className={table.th}>Payment</th>
                <th scope="col" className={table.thRight}>Amount (ETB)</th>
                <th scope="col" className={table.th}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.items.map((e) => {
                const voided = e.status === "VOIDED";
                return (
                  <tr key={e.id} className={voided ? "bg-slate-50 text-slate-500" : undefined}>
                    <td className={table.td}>
                      <Link href={`/expenses/${e.id}`} className="font-mono font-medium text-slate-900 hover:underline">
                        {e.reference}
                      </Link>
                    </td>
                    <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(e.expenseDate)}</td>
                    <td className={`${table.td} max-w-xs ${voided ? "line-through" : ""}`}>{e.description}</td>
                    <td className={table.td}>{e.categoryName}</td>
                    <td className={`${table.td} whitespace-nowrap`}>{PAYMENT_METHOD_LABELS[e.paymentMethod]}</td>
                    <td className={`${table.tdRight} font-medium ${voided ? "text-slate-400 line-through" : "text-slate-900"}`}>{formatAmount(e.amount)}</td>
                    <td className={table.td}>
                      <ExpenseStatusBadge status={e.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Pagination basePath="/reports/expenses" params={paginationParams(params)} page={report.rows.page} totalPages={report.rows.totalPages} total={report.rows.total} />
    </div>
  );
}
