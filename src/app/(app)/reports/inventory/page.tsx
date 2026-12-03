import type { Metadata } from "next";
import Link from "next/link";
import { FilterProblems, hasReportFilters, paginationParams, parseReportParams, ReportHeader, SummaryCard, SummaryGrid } from "@/components/reports/report-ui";
import { ActiveBadge, EmptyState, Pagination, StockBadge } from "@/components/ui/display";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/ui/filter-bar";
import { table } from "@/components/ui/styles";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { inventoryReportQuerySchema } from "@/lib/validation/reports";
import { requireAdmin } from "@/server/auth/current-admin";
import { listActiveCategoryOptions } from "@/server/inventory/categories";
import { getInventoryReport } from "@/server/reports/inventory";

export const metadata: Metadata = { title: "Inventory report" };

const STOCK = [
  { value: "all", label: "Any stock level" },
  { value: "low", label: "Low stock (≤ minimum)" },
  { value: "out", label: "Out of stock" },
  { value: "in", label: "Above minimum" },
];
const STATUS = [
  { value: "active", label: "Active products" },
  { value: "archived", label: "Archived products" },
  { value: "all", label: "All products" },
];
const SORTS = [
  { value: "name", label: "Name" },
  { value: "sku", label: "SKU" },
  { value: "quantity", label: "Quantity (lowest first)" },
  { value: "cost_value_desc", label: "Cost value (highest first)" },
  { value: "sales_value_desc", label: "Sales value (highest first)" },
];

export default async function InventoryReportPage({ searchParams }: PageProps<"/reports/inventory">) {
  await requireAdmin();
  const params = firstValues(await searchParams);
  const { query, problems, exportQuery } = parseReportParams(inventoryReportQuerySchema, params);
  const [report, categories] = await Promise.all([getInventoryReport(query), listActiveCategoryOptions()]);
  const s = report.summary;
  const filtered = Boolean(query.q || query.categoryId) || query.stock !== "all";

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ReportHeader report="inventory" exportQuery={exportQuery}>
        Current position, valued at today&apos;s prices. Totals cover active products{filtered ? " matching the filters" : ""}; archived products
        can be listed but are never counted.
      </ReportHeader>
      <FilterProblems problems={problems} />

      <FilterBar action="/reports/inventory" hasFilters={hasReportFilters(params)}>
        <FilterSearch defaultValue={query.q} placeholder="Name or SKU" />
        <FilterSelect
          id="filter-category"
          name="categoryId"
          label="Category"
          defaultValue={query.categoryId ?? ""}
          options={[{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <FilterSelect id="filter-stock" name="stock" label="Stock level" defaultValue={query.stock} options={STOCK} />
        <FilterSelect id="filter-status" name="status" label="Products listed" defaultValue={query.status} options={STATUS} />
        <FilterSelect id="filter-sort" name="sort" label="Sort by" defaultValue={query.sort} options={SORTS} />
      </FilterBar>

      <SummaryGrid>
        <SummaryCard label="Active products" value={formatQuantity(s.activeProducts)} hint={s.archivedProducts ? `${formatQuantity(s.archivedProducts)} archived (excluded)` : undefined} />
        <SummaryCard label="Units in stock" value={formatQuantity(s.totalUnits)} />
        <SummaryCard label="Inventory value (cost)" value={formatMoney(s.costValue)} hint="Σ quantity × cost price" />
        <SummaryCard label="Potential sales value" value={formatMoney(s.salesValue)} hint="Σ quantity × selling price. Not realized revenue or profit." />
        <SummaryCard label="Low stock" value={formatQuantity(s.lowStockProducts)} hint="Quantity ≤ minimum (incl. out of stock)" />
        <SummaryCard label="Out of stock" value={formatQuantity(s.outOfStockProducts)} />
      </SummaryGrid>

      {report.rows.items.length === 0 ? (
        <EmptyState title="No products match">Try another search or filter.</EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Product</th>
                <th scope="col" className={table.th}>Category</th>
                <th scope="col" className={table.thRight}>Qty</th>
                <th scope="col" className={table.thRight}>Min.</th>
                <th scope="col" className={table.thRight}>Cost</th>
                <th scope="col" className={table.thRight}>Selling</th>
                <th scope="col" className={table.thRight}>Cost value</th>
                <th scope="col" className={table.thRight}>Sales value</th>
                <th scope="col" className={table.th}>Stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.items.map((p) => (
                <tr key={p.id} className={!p.isActive ? "bg-slate-50 text-slate-500" : p.stockStatus !== "in" ? "bg-amber-50/60" : undefined}>
                  <td className={table.td}>
                    <Link href={`/products/${p.id}`} className="font-medium text-slate-900 hover:underline">
                      {p.name}
                    </Link>
                    <div className="font-mono text-xs text-slate-500">{p.sku}</div>
                  </td>
                  <td className={table.td}>{p.categoryName}</td>
                  <td className={`${table.tdRight} font-semibold`}>{formatQuantity(p.quantity)}</td>
                  <td className={table.tdRight}>{formatQuantity(p.minStockLevel)}</td>
                  <td className={table.tdRight}>{formatAmount(p.costPrice)}</td>
                  <td className={table.tdRight}>{formatAmount(p.sellingPrice)}</td>
                  <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(p.costValue)}</td>
                  <td className={table.tdRight}>{formatAmount(p.salesValue)}</td>
                  <td className={table.td}>{p.isActive ? <StockBadge status={p.stockStatus} /> : <ActiveBadge isActive={false} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination basePath="/reports/inventory" params={paginationParams(params)} page={report.rows.page} totalPages={report.rows.totalPages} total={report.rows.total} />
    </div>
  );
}
