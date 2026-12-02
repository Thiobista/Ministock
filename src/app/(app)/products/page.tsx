import type { Metadata } from "next";
import Link from "next/link";
import { ActiveBadge, EmptyState, PageHeader, Pagination, StockBadge } from "@/components/ui/display";
import { FilterBar, FilterSearch, FilterSelect, STATUS_OPTIONS } from "@/components/ui/filter-bar";
import { table } from "@/components/ui/styles";
import { formatAmount, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { productListQuerySchema } from "@/lib/validation/inventory";
import { requireAdmin } from "@/server/auth/current-admin";
import { listActiveCategoryOptions } from "@/server/inventory/categories";
import { listProducts } from "@/server/inventory/products";
import { ProductFormDialog } from "./product-form-dialog";

export const metadata: Metadata = { title: "Products" };

const STOCK_OPTIONS = [
  { value: "all", label: "Any stock level" },
  { value: "low", label: "Low stock (≤ minimum)" },
  { value: "out", label: "Out of stock" },
  { value: "in", label: "Above minimum" },
];

const SORT_OPTIONS = [
  { value: "name", label: "Name" },
  { value: "sku", label: "SKU" },
  { value: "quantity", label: "Quantity (lowest first)" },
  { value: "updated", label: "Recently updated" },
];

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  await requireAdmin();
  const query = productListQuerySchema.parse(firstValues(await searchParams));
  const [result, categories] = await Promise.all([listProducts(query), listActiveCategoryOptions()]);
  const hasFilters =
    Boolean(query.q || query.categoryId) || query.stock !== "all" || query.status !== "active" || query.sort !== "name";

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Products"
        description="Quantities change only through recorded stock movements. Prices in ETB."
        actions={<ProductFormDialog categories={categories} />}
      />
      {categories.length === 0 && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Create an active <Link href="/categories" className="font-medium underline">category</Link> before adding products.
        </p>
      )}

      <FilterBar action="/products" hasFilters={hasFilters}>
        <FilterSearch defaultValue={query.q} placeholder="Name or SKU" />
        <FilterSelect
          id="filter-category"
          name="categoryId"
          label="Category"
          defaultValue={query.categoryId ?? ""}
          options={[{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <FilterSelect id="filter-stock" name="stock" label="Stock level" defaultValue={query.stock} options={STOCK_OPTIONS} />
        <FilterSelect id="filter-status" name="status" label="Status" defaultValue={query.status} options={STATUS_OPTIONS} />
        <FilterSelect id="filter-sort" name="sort" label="Sort by" defaultValue={query.sort} options={SORT_OPTIONS} />
      </FilterBar>

      {result.items.length === 0 ? (
        <EmptyState title={hasFilters ? "No products match your filters" : "No products yet"}>
          {hasFilters ? "Try a different search or filter." : "Add your first product with its opening stock."}
        </EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Product</th>
                <th scope="col" className={table.th}>SKU</th>
                <th scope="col" className={table.th}>Category</th>
                <th scope="col" className={table.thRight}>Cost</th>
                <th scope="col" className={table.thRight}>Selling</th>
                <th scope="col" className={table.thRight}>Quantity</th>
                <th scope="col" className={table.thRight}>Min.</th>
                <th scope="col" className={table.th}>Stock</th>
                <th scope="col" className={table.th}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.items.map((p) => (
                <tr key={p.id} className={p.isActive && p.stockStatus !== "in" ? "bg-amber-50/60" : undefined}>
                  <td className={table.td}>
                    <Link href={`/products/${p.id}`} className="font-medium text-slate-900 hover:underline">
                      {p.name}
                    </Link>
                  </td>
                  <td className={`${table.td} font-mono text-xs`}>{p.sku}</td>
                  <td className={table.td}>{p.categoryName}</td>
                  <td className={table.tdRight}>{formatAmount(p.costPrice)}</td>
                  <td className={table.tdRight}>{formatAmount(p.sellingPrice)}</td>
                  <td className={`${table.tdRight} font-semibold text-slate-900`}>{formatQuantity(p.quantity)}</td>
                  <td className={table.tdRight}>{formatQuantity(p.minStockLevel)}</td>
                  <td className={table.td}>
                    <StockBadge status={p.stockStatus} />
                  </td>
                  <td className={table.td}>
                    <ActiveBadge isActive={p.isActive} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        basePath="/products"
        params={{
          q: query.q,
          categoryId: query.categoryId,
          stock: query.stock === "all" ? undefined : query.stock,
          status: query.status === "active" ? undefined : query.status,
          sort: query.sort === "name" ? undefined : query.sort,
        }}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
      />
    </div>
  );
}
