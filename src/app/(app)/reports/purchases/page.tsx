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
} from "@/components/reports/report-ui";
import { EmptyState, Pagination } from "@/components/ui/display";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/ui/filter-bar";
import { table } from "@/components/ui/styles";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { purchaseReportQuerySchema } from "@/lib/validation/reports";
import { requireAdmin } from "@/server/auth/current-admin";
import { listSupplierOptions } from "@/server/inventory/suppliers";
import { getPurchaseReport } from "@/server/reports/purchases";

export const metadata: Metadata = { title: "Purchase report" };

const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "amount_desc", label: "Highest amount" },
  { value: "quantity_desc", label: "Most units" },
];

export default async function PurchaseReportPage({ searchParams }: PageProps<"/reports/purchases">) {
  await requireAdmin();
  const params = firstValues(await searchParams);
  const { query, problems, exportQuery } = parseReportParams(purchaseReportQuerySchema, params);
  const [report, suppliers] = await Promise.all([getPurchaseReport(query), listSupplierOptions()]);
  const s = report.summary;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ReportHeader report="purchases" range={report.range} exportQuery={exportQuery}>
        Unit costs as recorded at purchase time. Purchases are inventory, not operating expenses, and are not subtracted from profit.
      </ReportHeader>
      <FilterProblems problems={problems} />

      <FilterBar action="/reports/purchases" hasFilters={hasReportFilters(params)}>
        <PeriodFields range={report.range} />
        <FilterSearch defaultValue={query.q} placeholder="e.g. PUR-000012" label="Purchase reference" />
        <FilterSelect
          id="filter-supplier"
          name="supplierId"
          label="Supplier"
          defaultValue={query.supplierId ?? ""}
          options={[{ value: "", label: "All suppliers" }, ...suppliers.map((x) => ({ value: x.id, label: x.isActive ? x.name : `${x.name} (archived)` }))]}
        />
        <FilterSelect id="filter-sort" name="sort" label="Sort by" defaultValue={query.sort} options={SORTS} />
      </FilterBar>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Number of purchases" value={formatQuantity(s.purchaseCount)} />
        <SummaryCard label="Total purchase amount" value={formatMoney(s.totalAmount)} />
        <SummaryCard label="Total quantity purchased" value={formatQuantity(s.totalQuantity)} hint="Units" />
        <SummaryCard label="Average purchase value" value={formatMoney(s.averagePurchaseValue)} />
      </div>

      {report.rows.items.length === 0 ? (
        <EmptyState title="No purchases in this period">Try another period or clear the filters.</EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Reference</th>
                <th scope="col" className={table.th}>Date</th>
                <th scope="col" className={table.th}>Supplier</th>
                <th scope="col" className={table.thRight}>Items</th>
                <th scope="col" className={table.thRight}>Total quantity</th>
                <th scope="col" className={table.thRight}>Total amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.items.map((r) => (
                <tr key={r.id}>
                  <td className={table.td}>
                    <Link href={`/purchases/${r.id}`} className="font-mono font-medium text-slate-900 hover:underline">
                      {r.reference}
                    </Link>
                  </td>
                  <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(r.purchaseDate)}</td>
                  <td className={table.td}>{r.supplierName ?? <span className="text-slate-400">—</span>}</td>
                  <td className={table.tdRight}>{formatQuantity(r.itemCount)}</td>
                  <td className={table.tdRight}>{formatQuantity(r.totalQuantity)}</td>
                  <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(r.totalAmount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50">
              <tr>
                <th scope="row" colSpan={4} className={table.thRight}>Totals for all {formatQuantity(s.purchaseCount)} purchases (ETB)</th>
                <td className={`${table.tdRight} font-semibold`}>{formatQuantity(s.totalQuantity)}</td>
                <td className={`${table.tdRight} font-semibold text-slate-900`}>{formatAmount(s.totalAmount)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <Pagination basePath="/reports/purchases" params={paginationParams(params)} page={report.rows.page} totalPages={report.rows.totalPages} total={report.rows.total} />
    </div>
  );
}
