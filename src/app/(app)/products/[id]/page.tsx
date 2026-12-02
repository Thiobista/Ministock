import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { MovementTable } from "@/components/movement-table";
import { StatusToggle } from "@/components/status-toggle";
import { ActiveBadge, EmptyState, Pagination, StockBadge } from "@/components/ui/display";
import { card } from "@/components/ui/styles";
import { formatBusinessDateTime } from "@/lib/dates";
import { formatMoney, formatQuantity } from "@/lib/money";
import { firstValues } from "@/lib/search-params";
import { idSchema, paginationShape } from "@/lib/validation/common";
import { requireAdmin } from "@/server/auth/current-admin";
import { listActiveCategoryOptions } from "@/server/inventory/categories";
import { getProduct } from "@/server/inventory/products";
import { listMovements } from "@/server/inventory/stock";
import { ProductFormDialog } from "../product-form-dialog";
import { StockAdjustmentDialog } from "./stock-adjustment-dialog";

export const metadata: Metadata = { title: "Product" };

const historyQuerySchema = z.object({ page: paginationShape.page });

export default async function ProductDetailPage({ params, searchParams }: PageProps<"/products/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) notFound();

  const { page } = historyQuerySchema.parse(firstValues(await searchParams));
  const [product, history, categories] = await Promise.all([
    getProduct(parsedId.data),
    listMovements({ productId: parsedId.data, page, pageSize: 20 }),
    listActiveCategoryOptions(),
  ]);
  if (!product) notFound();

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/products" className="hover:underline">
          Products
        </Link>{" "}
        / <span className="text-slate-900">{product.name}</span>
      </nav>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{product.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span className="font-mono">{product.sku}</span>· {product.categoryName}
            <ActiveBadge isActive={product.isActive} />
            {product.isActive && <StockBadge status={product.stockStatus} />}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {product.isActive && (
            <>
              <StockAdjustmentDialog product={product} />
              <ProductFormDialog categories={categories} product={product} triggerClassName={undefined} />
            </>
          )}
          <StatusToggle
            endpoint={`/api/products/${product.id}/status`}
            isActive={product.isActive}
            entityLabel="Product"
            name={product.name}
            archiveNote="Its stock history is kept. Archived products are excluded from inventory totals."
          />
        </div>
      </div>

      {!product.isActive && (
        <p className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">
          This product is archived. Reactivate it to edit details or adjust stock.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Current quantity" value={formatQuantity(product.quantity)} emphasis={product.isActive && product.stockStatus !== "in"} />
        <Stat label="Minimum stock" value={formatQuantity(product.minStockLevel)} />
        <Stat label="Cost price" value={formatMoney(product.costPrice)} />
        <Stat label="Selling price" value={formatMoney(product.sellingPrice)} />
      </div>

      <section className={`${card} p-5`} aria-labelledby="details-heading">
        <h2 id="details-heading" className="text-sm font-medium text-slate-500">
          Details
        </h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <Detail label="Category">
            {product.categoryName}
            {!product.categoryIsActive && " (inactive)"}
          </Detail>
          <Detail label="Description">{product.description ?? <span className="text-slate-400">None</span>}</Detail>
          <Detail label="Created">{formatBusinessDateTime(new Date(product.createdAt))}</Detail>
          <Detail label="Last updated">{formatBusinessDateTime(new Date(product.updatedAt))}</Detail>
        </dl>
      </section>

      <section className="space-y-3" aria-labelledby="history-heading">
        <div>
          <h2 id="history-heading" className="text-lg font-semibold">
            Stock movement history
          </h2>
          <p className="text-sm text-slate-600">
            Every change to this product&apos;s quantity, newest first. Entries are permanent and cannot be edited.
          </p>
        </div>
        {history.items.length === 0 ? (
          <EmptyState title="No movements on this page" />
        ) : (
          <MovementTable movements={history.items} />
        )}
        <Pagination
          basePath={`/products/${product.id}`}
          params={{}}
          page={history.page}
          totalPages={history.totalPages}
          total={history.total}
        />
      </section>
    </div>
  );
}

function Stat({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div className={`${card} p-4 ${emphasis ? "border-amber-300 bg-amber-50" : ""}`}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-slate-900">{children}</dd>
    </div>
  );
}
