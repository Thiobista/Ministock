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
import { EmptyState, MovementTypeBadge, Pagination, SignedQuantity } from "@/components/ui/display";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/ui/filter-bar";
import { card, table } from "@/components/ui/styles";
import { formatBusinessDateTime } from "@/lib/dates";
import { formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { stockMovementReportQuerySchema } from "@/lib/validation/reports";
import { requireAdmin } from "@/server/auth/current-admin";
import { listActiveProductOptions } from "@/server/inventory/products";
import { getStockMovementReport, MOVEMENT_TYPE_LABELS } from "@/server/reports/stock-movements";

export const metadata: Metadata = { title: "Stock movement report" };

const signed = (value: number) => (value > 0 ? `+${formatQuantity(value)}` : value < 0 ? `−${formatQuantity(-value)}` : "0");

export default async function StockMovementReportPage({ searchParams }: PageProps<"/reports/stock-movements">) {
  await requireAdmin();
  const params = firstValues(await searchParams);
  const { query, problems, exportQuery } = parseReportParams(stockMovementReportQuerySchema, params);
  const [report, products] = await Promise.all([getStockMovementReport(query), listActiveProductOptions()]);
  const s = report.summary;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ReportHeader report="stock-movements" range={report.range} rangeNote="by date recorded" exportQuery={exportQuery}>
        Read directly from the append-only stock ledger. Entries are never edited or deleted.
      </ReportHeader>
      <FilterProblems problems={problems} />

      <FilterBar action="/reports/stock-movements" hasFilters={hasReportFilters(params)}>
        <PeriodFields range={report.range} />
        <FilterSearch defaultValue={query.q} placeholder="Product name or SKU" label="Product search" />
        <FilterSelect
          id="filter-product"
          name="productId"
          label="Product"
          defaultValue={query.productId ?? ""}
          options={[{ value: "", label: "All products" }, ...products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }))]}
        />
        <FilterSelect
          id="filter-type"
          name="type"
          label="Movement type"
          defaultValue={query.type ?? ""}
          options={[{ value: "", label: "All types" }, ...Object.entries(MOVEMENT_TYPE_LABELS).map(([value, label]) => ({ value, label }))]}
        />
        <FilterSelect
          id="filter-sort"
          name="sort"
          label="Order"
          defaultValue={query.sort}
          options={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
          ]}
        />
      </FilterBar>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Movements" value={formatQuantity(s.movementCount)} />
        <SummaryCard label="Units in" value={`+${formatQuantity(s.unitsIn)}`} />
        <SummaryCard label="Units out" value={`−${formatQuantity(s.unitsOut)}`} />
        <SummaryCard label="Net change" value={signed(s.netChange)} />
      </div>
      {s.byType.length > 0 && (
        <p className={`${card} flex flex-wrap gap-x-6 gap-y-1 px-4 py-3 text-sm text-slate-700`}>
          {s.byType.map((x) => (
            <span key={x.type}>
              <span className="font-medium">{x.label}:</span> {formatQuantity(x.count)} ({signed(x.netChange)} units)
            </span>
          ))}
        </p>
      )}

      {report.rows.items.length === 0 ? (
        <EmptyState title="No stock movements in this period">Try another period or clear the filters.</EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Recorded (Addis Ababa)</th>
                <th scope="col" className={table.th}>Product</th>
                <th scope="col" className={table.th}>Type</th>
                <th scope="col" className={table.th}>Reference</th>
                <th scope="col" className={table.thRight}>Before</th>
                <th scope="col" className={table.thRight}>Change</th>
                <th scope="col" className={table.thRight}>After</th>
                <th scope="col" className={table.th}>Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.items.map((m) => (
                <tr key={m.id}>
                  <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDateTime(new Date(m.createdAt))}</td>
                  <td className={table.td}>
                    <Link href={`/products/${m.productId}`} className="font-medium text-slate-900 hover:underline">
                      {m.productName}
                    </Link>
                    <div className="font-mono text-xs text-slate-500">{m.productSku}</div>
                  </td>
                  <td className={table.td}>
                    <MovementTypeBadge type={m.type} />
                  </td>
                  <td className={table.td}>
                    {m.purchaseId ? (
                      <Link href={`/purchases/${m.purchaseId}`} className="font-mono text-xs font-medium text-slate-900 hover:underline">
                        {m.purchaseReference}
                      </Link>
                    ) : m.saleId ? (
                      <Link href={`/sales/${m.saleId}`} className="font-mono text-xs font-medium text-slate-900 hover:underline">
                        {m.saleReference}
                      </Link>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className={table.tdRight}>{formatQuantity(m.quantityBefore)}</td>
                  <td className={table.tdRight}>
                    <SignedQuantity value={m.quantityChange} />
                  </td>
                  <td className={`${table.tdRight} font-medium text-slate-900`}>{formatQuantity(m.quantityAfter)}</td>
                  <td className={`${table.td} max-w-xs`}>
                    {m.reason ?? (m.type === "OPENING" ? <span className="text-slate-500">Opening balance</span> : <span className="text-slate-400">—</span>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        basePath="/reports/stock-movements"
        params={paginationParams(params)}
        page={report.rows.page}
        totalPages={report.rows.totalPages}
        total={report.rows.total}
      />
    </div>
  );
}
