import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/display";
import { FilterBar, FilterDate, FilterSearch, FilterSelect } from "@/components/ui/filter-bar";
import { button, table } from "@/components/ui/styles";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { purchaseListQuerySchema } from "@/lib/validation/transactions";
import { requireAdmin } from "@/server/auth/current-admin";
import { listSupplierOptions } from "@/server/inventory/suppliers";
import { listPurchases } from "@/server/transactions/purchases";

export const metadata: Metadata = { title: "Purchases" };

const SORT_OPTIONS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "total", label: "Highest total" },
];

export default async function PurchasesPage({ searchParams }: PageProps<"/purchases">) {
  await requireAdmin();
  const query = purchaseListQuerySchema.parse(firstValues(await searchParams));
  const [result, suppliers] = await Promise.all([listPurchases(query), listSupplierOptions()]);
  const hasFilters = Boolean(query.q || query.from || query.to || query.supplierId) || query.sort !== "newest";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Purchases"
        description="Stock received from suppliers. Amounts in ETB, as recorded at purchase time."
        actions={
          <Link href="/purchases/new" className={button.primary}>
            New purchase
          </Link>
        }
      />

      <FilterBar action="/purchases" hasFilters={hasFilters}>
        <FilterSearch defaultValue={query.q} placeholder="e.g. PUR-000012" label="Reference" />
        <FilterDate id="filter-from" name="from" label="From" defaultValue={query.from} />
        <FilterDate id="filter-to" name="to" label="To" defaultValue={query.to} />
        <FilterSelect
          id="filter-supplier"
          name="supplierId"
          label="Supplier"
          defaultValue={query.supplierId ?? ""}
          options={[
            { value: "", label: "All suppliers" },
            ...suppliers.map((s) => ({ value: s.id, label: s.isActive ? s.name : `${s.name} (archived)` })),
          ]}
        />
        <FilterSelect id="filter-sort" name="sort" label="Sort by" defaultValue={query.sort} options={SORT_OPTIONS} />
      </FilterBar>

      {result.items.length === 0 ? (
        <EmptyState title={hasFilters ? "No purchases match your filters" : "No purchases yet"}>
          {hasFilters ? (
            "Try a different reference, date range or supplier."
          ) : (
            <Link href="/purchases/new" className="underline">
              Record your first purchase
            </Link>
          )}
        </EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Reference</th>
                <th scope="col" className={table.th}>Date</th>
                <th scope="col" className={table.th}>Supplier</th>
                <th scope="col" className={table.thRight}>Items</th>
                <th scope="col" className={table.thRight}>Total (ETB)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.items.map((p) => (
                <tr key={p.id}>
                  <td className={table.td}>
                    <Link href={`/purchases/${p.id}`} className="font-mono font-medium text-slate-900 hover:underline">
                      {p.reference}
                    </Link>
                  </td>
                  <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(p.purchaseDate)}</td>
                  <td className={table.td}>{p.supplierName ?? <span className="text-slate-400">—</span>}</td>
                  <td className={table.tdRight}>{formatQuantity(p.itemCount)}</td>
                  <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(p.totalAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        basePath="/purchases"
        params={{
          q: query.q,
          from: query.from,
          to: query.to,
          supplierId: query.supplierId,
          sort: query.sort === "newest" ? undefined : query.sort,
        }}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
      />
    </div>
  );
}
