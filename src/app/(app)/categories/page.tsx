import type { Metadata } from "next";
import { ActiveBadge, EmptyState, PageHeader, Pagination } from "@/components/ui/display";
import { FilterBar, FilterSearch, FilterSelect, STATUS_OPTIONS } from "@/components/ui/filter-bar";
import { table } from "@/components/ui/styles";
import { firstValues } from "@/lib/search-params";
import { categoryListQuerySchema } from "@/lib/validation/inventory";
import { requireAdmin } from "@/server/auth/current-admin";
import { listCategories } from "@/server/inventory/categories";
import { CategoryFormDialog } from "./category-form-dialog";
import { CategoryRowActions } from "./category-row-actions";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage({ searchParams }: PageProps<"/categories">) {
  await requireAdmin();
  const query = categoryListQuerySchema.parse(firstValues(await searchParams));
  const result = await listCategories(query);
  const hasFilters = Boolean(query.q) || query.status !== "active";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Categories"
        description="Group products. Categories in use can be archived but not deleted."
        actions={<CategoryFormDialog />}
      />

      <FilterBar action="/categories" hasFilters={hasFilters}>
        <FilterSearch defaultValue={query.q} placeholder="Category name" />
        <FilterSelect id="filter-status" name="status" label="Status" defaultValue={query.status} options={STATUS_OPTIONS} />
      </FilterBar>

      {result.items.length === 0 ? (
        <EmptyState title={hasFilters ? "No categories match your filters" : "No categories yet"}>
          {hasFilters ? "Try a different search or status." : "Create a category to start adding products."}
        </EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Name</th>
                <th scope="col" className={table.th}>Description</th>
                <th scope="col" className={table.thRight}>Products</th>
                <th scope="col" className={table.th}>Status</th>
                <th scope="col" className={table.thRight}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.items.map((category) => (
                <tr key={category.id}>
                  <td className={`${table.td} font-medium text-slate-900`}>{category.name}</td>
                  <td className={`${table.td} max-w-xs truncate`} title={category.description ?? undefined}>
                    {category.description ?? <span className="text-slate-400">—</span>}
                  </td>
                  <td className={table.tdRight}>{category.productCount}</td>
                  <td className={table.td}>
                    <ActiveBadge isActive={category.isActive} />
                  </td>
                  <td className={table.tdRight}>
                    <CategoryRowActions category={category} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        basePath="/categories"
        params={{ q: query.q, status: query.status === "active" ? undefined : query.status }}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
      />
    </div>
  );
}
