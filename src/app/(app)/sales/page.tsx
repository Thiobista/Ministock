import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/display";
import { FilterBar, FilterDate, FilterSearch, FilterSelect } from "@/components/ui/filter-bar";
import { button, table } from "@/components/ui/styles";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { saleListQuerySchema } from "@/lib/validation/transactions";
import { requireAdmin } from "@/server/auth/current-admin";
import { listSales } from "@/server/transactions/sales";

export const metadata: Metadata = { title: "Sales" };

const SORT_OPTIONS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "total", label: "Highest revenue" },
];

export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  await requireAdmin();
  const query = saleListQuerySchema.parse(firstValues(await searchParams));
  const result = await listSales(query);
  const hasFilters = Boolean(query.q || query.from || query.to) || query.sort !== "newest";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Sales"
        description="Recorded sales with the prices and costs in effect at the time of sale. Amounts in ETB."
        actions={
          <Link href="/sales/new" className={button.primary}>
            New sale
          </Link>
        }
      />

      <FilterBar action="/sales" hasFilters={hasFilters}>
        <FilterSearch defaultValue={query.q} placeholder="e.g. SAL-000012" label="Reference" />
        <FilterDate id="filter-from" name="from" label="From" defaultValue={query.from} />
        <FilterDate id="filter-to" name="to" label="To" defaultValue={query.to} />
        <FilterSelect id="filter-sort" name="sort" label="Sort by" defaultValue={query.sort} options={SORT_OPTIONS} />
      </FilterBar>

      {result.items.length === 0 ? (
        <EmptyState title={hasFilters ? "No sales match your filters" : "No sales yet"}>
          {hasFilters ? (
            "Try a different reference or date range."
          ) : (
            <Link href="/sales/new" className="underline">
              Record your first sale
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
                <th scope="col" className={table.thRight}>Items</th>
                <th scope="col" className={table.thRight}>Revenue (ETB)</th>
                <th scope="col" className={table.thRight}>Gross profit (ETB)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.items.map((s) => (
                <tr key={s.id}>
                  <td className={table.td}>
                    <Link href={`/sales/${s.id}`} className="font-mono font-medium text-slate-900 hover:underline">
                      {s.reference}
                    </Link>
                  </td>
                  <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(s.saleDate)}</td>
                  <td className={table.tdRight}>{formatQuantity(s.itemCount)}</td>
                  <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(s.totalAmount)}</td>
                  <td className={table.tdRight}>{formatAmount(s.grossProfit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        basePath="/sales"
        params={{ q: query.q, from: query.from, to: query.to, sort: query.sort === "newest" ? undefined : query.sort }}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
      />
    </div>
  );
}
