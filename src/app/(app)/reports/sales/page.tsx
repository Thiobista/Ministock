import type { Metadata } from "next";
import Link from "next/link";
import {
  FilterProblems,
  hasReportFilters,
  paginationParams,
  parseReportParams,
  PeriodFields,
  ReportHeader,
  SummaryCard,
  SummaryGrid,
} from "@/components/reports/report-ui";
import { EmptyState, Pagination } from "@/components/ui/display";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/ui/filter-bar";
import { table } from "@/components/ui/styles";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { salesReportQuerySchema } from "@/lib/validation/reports";
import { requireAdmin } from "@/server/auth/current-admin";
import { listActiveProductOptions } from "@/server/inventory/products";
import { getSalesReport } from "@/server/reports/sales";

export const metadata: Metadata = { title: "Sales report" };

const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "revenue_desc", label: "Highest revenue" },
  { value: "profit_desc", label: "Highest gross profit" },
];

export default async function SalesReportPage({ searchParams }: PageProps<"/reports/sales">) {
  await requireAdmin();
  const params = firstValues(await searchParams);
  const { query, problems, exportQuery } = parseReportParams(salesReportQuerySchema, params);
  const [report, products] = await Promise.all([getSalesReport(query), listActiveProductOptions()]);
  const s = report.summary;
  const hasFilters = hasReportFilters(params);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ReportHeader report="sales" range={report.range} exportQuery={exportQuery}>
        Amounts use the prices and costs recorded at the time of each sale.
        {query.productId && " Filtered by product: amounts cover that product's lines only."}
      </ReportHeader>
      <FilterProblems problems={problems} />

      <FilterBar action="/reports/sales" hasFilters={hasFilters}>
        <PeriodFields range={report.range} />
        <FilterSearch defaultValue={query.q} placeholder="e.g. SAL-000012" label="Sale reference" />
        <FilterSelect
          id="filter-product"
          name="productId"
          label="Product"
          defaultValue={query.productId ?? ""}
          options={[{ value: "", label: "All products" }, ...products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }))]}
        />
        <FilterSelect id="filter-sort" name="sort" label="Sort by" defaultValue={query.sort} options={SORTS} />
      </FilterBar>

      <SummaryGrid>
        <SummaryCard label="Number of sales" value={formatQuantity(s.salesCount)} />
        <SummaryCard label="Sales revenue" value={formatMoney(s.revenue)} />
        <SummaryCard label="Cost of goods sold" value={formatMoney(s.cogs)} />
        <SummaryCard label="Gross profit" value={formatMoney(s.grossProfit)} tone={s.grossProfit.startsWith("-") ? "negative" : "default"} />
        <SummaryCard label="Average sale value" value={formatMoney(s.averageSaleValue)} hint="Revenue ÷ number of sales" />
        <SummaryCard label="Items sold" value={formatQuantity(s.itemsSold)} hint="Units" />
      </SummaryGrid>

      {report.rows.items.length === 0 ? (
        <EmptyState title="No sales in this period">Try another period or clear the filters.</EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Reference</th>
                <th scope="col" className={table.th}>Date</th>
                <th scope="col" className={table.th}>Items</th>
                <th scope="col" className={table.thRight}>Quantity</th>
                <th scope="col" className={table.thRight}>Revenue</th>
                <th scope="col" className={table.thRight}>Cost</th>
                <th scope="col" className={table.thRight}>Gross profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.items.map((r) => (
                <tr key={r.id}>
                  <td className={table.td}>
                    <Link href={`/sales/${r.id}`} className="font-mono font-medium text-slate-900 hover:underline">
                      {r.reference}
                    </Link>
                  </td>
                  <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(r.saleDate)}</td>
                  <td className={`${table.td} max-w-sm`}>{r.items}</td>
                  <td className={table.tdRight}>{formatQuantity(r.quantity)}</td>
                  <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(r.revenue)}</td>
                  <td className={table.tdRight}>{formatAmount(r.cost)}</td>
                  <td className={`${table.tdRight} ${r.grossProfit.startsWith("-") ? "text-red-700" : ""}`}>{formatAmount(r.grossProfit)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50">
              <tr>
                <th scope="row" colSpan={3} className={table.thRight}>Totals for all {formatQuantity(s.salesCount)} sales (ETB)</th>
                <td className={`${table.tdRight} font-semibold`}>{formatQuantity(s.itemsSold)}</td>
                <td className={`${table.tdRight} font-semibold text-slate-900`}>{formatAmount(s.revenue)}</td>
                <td className={`${table.tdRight} font-semibold`}>{formatAmount(s.cogs)}</td>
                <td className={`${table.tdRight} font-semibold`}>{formatAmount(s.grossProfit)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <Pagination basePath="/reports/sales" params={paginationParams(params)} page={report.rows.page} totalPages={report.rows.totalPages} total={report.rows.total} />
    </div>
  );
}

