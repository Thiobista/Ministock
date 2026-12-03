import type { Metadata } from "next";
import Link from "next/link";
import { FilterProblems, hasReportFilters, parseReportParams, PeriodFields, ReportHeader, SummaryCard } from "@/components/reports/report-ui";
import { FilterBar } from "@/components/ui/filter-bar";
import { card, table } from "@/components/ui/styles";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { profitLossQuerySchema } from "@/lib/validation/reports";
import { requireAdmin } from "@/server/auth/current-admin";
import { getProfitLossReport } from "@/server/reports/profit-loss";

export const metadata: Metadata = { title: "Profit and loss" };

const pct = (value: string | null) => (value === null ? "—" : `${value}%`);
const negative = (value: string) => value.startsWith("-");

export default async function ProfitLossPage({ searchParams }: PageProps<"/reports/profit-loss">) {
  await requireAdmin();
  const params = firstValues(await searchParams);
  const { query, problems, exportQuery } = parseReportParams(profitLossQuerySchema, params);
  const report = await getProfitLossReport(query);
  const x = report.totals;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ReportHeader report="profit-loss" range={report.range} exportQuery={exportQuery}>
        The same figures as the dashboard for this period. Voided expenses are excluded; purchases are never subtracted.
      </ReportHeader>
      <FilterProblems problems={problems} />

      <FilterBar action="/reports/profit-loss" hasFilters={hasReportFilters(params)}>
        <PeriodFields range={report.range} />
      </FilterBar>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Net profit" value={formatMoney(x.netProfit)} tone={negative(x.netProfit) ? "negative" : "default"} hint={`Net margin ${pct(report.netMargin)}`} />
        <SummaryCard label="Gross profit" value={formatMoney(x.grossProfit)} tone={negative(x.grossProfit) ? "negative" : "default"} hint={`Gross margin ${pct(report.grossMargin)}`} />
        <SummaryCard label="Sales revenue" value={formatMoney(x.revenue)} hint={`${formatQuantity(x.salesCount)} sale${x.salesCount === 1 ? "" : "s"}`} />
        <SummaryCard label="Operating expenses" value={formatMoney(x.expensesTotal)} hint={`${formatQuantity(x.expensesCount)} valid expense${x.expensesCount === 1 ? "" : "s"}`} />
      </div>

      <section className={`${card} overflow-hidden`} aria-labelledby="statement-heading">
        <h2 id="statement-heading" className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-700">
          Statement (ETB)
        </h2>
        <dl className="divide-y divide-slate-100 text-sm">
          <Line label="Sales revenue" value={x.revenue} note="Σ sale line totals at the selling prices recorded on each sale" />
          <Line label="− Cost of goods sold" value={x.cogs} note="Σ quantity × unit cost recorded at the time of each sale" />
          <Line label="= Gross profit" value={x.grossProfit} strong note={`Gross profit margin: ${pct(report.grossMargin)} of revenue`} />
          <Line label="− Operating expenses" value={x.expensesTotal} note="Valid (not voided) expenses dated in this period" />
          <Line label="= Net profit" value={x.netProfit} strong note={`Net profit margin: ${pct(report.netMargin)} of revenue`} />
        </dl>
        {report.grossMargin === null && (
          <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Margins are not shown because there is no revenue in this period.</p>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-3" aria-labelledby="expense-breakdown-heading">
          <h2 id="expense-breakdown-heading" className="text-lg font-semibold">
            Operating expenses by category
          </h2>
          {report.expensesByCategory.length === 0 ? (
            <p className={`${card} px-4 py-3 text-sm text-slate-600`}>No valid expenses in this period.</p>
          ) : (
            <div className={table.wrapper}>
              <table className={table.table}>
                <thead className="bg-slate-50">
                  <tr>
                    <th scope="col" className={table.th}>Category</th>
                    <th scope="col" className={table.thRight}>Count</th>
                    <th scope="col" className={table.thRight}>Amount</th>
                    <th scope="col" className={table.thRight}>Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.expensesByCategory.map((c) => (
                    <tr key={c.categoryId}>
                      <td className={table.td}>{c.name}</td>
                      <td className={table.tdRight}>{formatQuantity(c.count)}</td>
                      <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(c.amount)}</td>
                      <td className={table.tdRight}>{pct(c.percent)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={`${card} h-fit space-y-2 p-5 text-sm text-slate-700`} aria-labelledby="purchases-note-heading">
          <h2 id="purchases-note-heading" className="text-sm font-medium text-slate-500">
            Purchases in this period (not in profit)
          </h2>
          <p className="text-xl font-semibold tabular-nums text-slate-900">{formatMoney(x.purchasesTotal)}</p>
          <p>
            {formatQuantity(x.purchasesCount)} purchase{x.purchasesCount === 1 ? "" : "s"}. Buying stock turns cash into inventory; its cost
            reaches profit as cost of goods sold when the goods are sold. See the{" "}
            <Link href="/reports/purchases" className="underline">
              purchase report
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

function Line({ label, value, note, strong = false }: { label: string; value: string; note: string; strong?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-baseline sm:justify-between ${strong ? "bg-slate-50" : ""}`}>
      <dt>
        <span className={strong ? "font-semibold text-slate-900" : "text-slate-800"}>{label}</span>
        <span className="block text-xs text-slate-500">{note}</span>
      </dt>
      <dd className={`tabular-nums ${strong ? "text-lg font-semibold" : ""} ${negative(value) ? "text-red-700" : "text-slate-900"}`}>{formatAmount(value)}</dd>
    </div>
  );
}
