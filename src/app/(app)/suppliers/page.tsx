import type { Metadata } from "next";
import { StatusToggle } from "@/components/status-toggle";
import { ActiveBadge, EmptyState, PageHeader, Pagination } from "@/components/ui/display";
import { FilterBar, FilterSearch, FilterSelect, STATUS_OPTIONS } from "@/components/ui/filter-bar";
import { table } from "@/components/ui/styles";
import { firstValues } from "@/lib/search-params";
import { supplierListQuerySchema } from "@/lib/validation/inventory";
import { requireAdmin } from "@/server/auth/current-admin";
import { listSuppliers } from "@/server/inventory/suppliers";
import { SupplierFormDialog } from "./supplier-form-dialog";

export const metadata: Metadata = { title: "Suppliers" };

export default async function SuppliersPage({ searchParams }: PageProps<"/suppliers">) {
  await requireAdmin();
  const query = supplierListQuerySchema.parse(firstValues(await searchParams));
  const result = await listSuppliers(query);
  const hasFilters = Boolean(query.q) || query.status !== "active";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Suppliers"
        description="Suppliers are archived rather than deleted, so purchase history stays intact."
        actions={<SupplierFormDialog />}
      />

      <FilterBar action="/suppliers" hasFilters={hasFilters}>
        <FilterSearch defaultValue={query.q} placeholder="Name, contact, phone or email" />
        <FilterSelect id="filter-status" name="status" label="Status" defaultValue={query.status} options={STATUS_OPTIONS} />
      </FilterBar>

      {result.items.length === 0 ? (
        <EmptyState title={hasFilters ? "No suppliers match your filters" : "No suppliers yet"}>
          {hasFilters ? "Try a different search or status." : "Add the businesses you buy stock from."}
        </EmptyState>
      ) : (
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Supplier</th>
                <th scope="col" className={table.th}>Contact</th>
                <th scope="col" className={table.th}>Phone</th>
                <th scope="col" className={table.th}>Email</th>
                <th scope="col" className={table.th}>Status</th>
                <th scope="col" className={table.thRight}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.items.map((supplier) => (
                <tr key={supplier.id}>
                  <td className={table.td}>
                    <div className="font-medium text-slate-900">{supplier.name}</div>
                    {supplier.address && <div className="max-w-xs truncate text-xs text-slate-500">{supplier.address}</div>}
                  </td>
                  <td className={table.td}>{supplier.contactPerson ?? <span className="text-slate-400">—</span>}</td>
                  <td className={table.td}>
                    {supplier.phone ? <a className="hover:underline" href={`tel:${supplier.phone.replace(/[^\d+]/g, "")}`}>{supplier.phone}</a> : <span className="text-slate-400">—</span>}
                  </td>
                  <td className={table.td}>
                    {supplier.email ? <a className="hover:underline" href={`mailto:${supplier.email}`}>{supplier.email}</a> : <span className="text-slate-400">—</span>}
                  </td>
                  <td className={table.td}>
                    <ActiveBadge isActive={supplier.isActive} />
                  </td>
                  <td className={table.tdRight}>
                    <div className="flex flex-wrap justify-end gap-2">
                      {supplier.isActive && <SupplierFormDialog supplier={supplier} />}
                      <StatusToggle
                        endpoint={`/api/suppliers/${supplier.id}/status`}
                        isActive={supplier.isActive}
                        entityLabel="Supplier"
                        name={supplier.name}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        basePath="/suppliers"
        params={{ q: query.q, status: query.status === "active" ? undefined : query.status }}
        page={result.page}
        totalPages={result.totalPages}
        total={result.total}
      />
    </div>
  );
}
