import type { Metadata } from "next";
import Link from "next/link";
import { MovementTable } from "@/components/movement-table";
import { EmptyState, StockBadge } from "@/components/ui/display";
import { button, card, table } from "@/components/ui/styles";
import { formatMoney, formatQuantity } from "@/lib/money";
import { requireAdmin } from "@/server/auth/current-admin";
import { getInventoryMetrics, getLowStockProducts, getRecentMovements } from "@/server/inventory/dashboard";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Dashboard" };

/**
 * Inventory dashboard: live figures from the database only. Financial metrics
 * (sales, purchases, expenses, COGS, profit) are intentionally absent until
 * those modules exist; no placeholder numbers are shown.
 */
export default async function DashboardPage() {
  await requireAdmin();
  const [metrics, lowStock, recentMovements, settings] = await Promise.all([
    getInventoryMetrics(),
    getLowStockProducts(8),
    getRecentMovements(8),
    getSettings(),
  ]);

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{settings?.businessName ?? "MiniStock"}</h1>
        <p className="mt-1 text-sm text-slate-600">Inventory overview. Figures include active products only.</p>
      </div>

      <section aria-labelledby="inventory-heading" className="space-y-3">
        <h2 id="inventory-heading" className="text-lg font-semibold">
          Inventory
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Metric label="Inventory value (at cost)" value={formatMoney(metrics.inventoryValue)} hint="Σ quantity × current cost price" />
          <Metric label="Units in stock" value={formatQuantity(metrics.totalUnits)} />
          <Metric
            label="Low-stock products"
            value={formatQuantity(metrics.lowStockProducts)}
            hint={`${formatQuantity(metrics.outOfStockProducts)} out of stock`}
            href="/products?stock=low"
            warn={metrics.lowStockProducts > 0}
          />
          <Metric
            label="Active products"
            value={formatQuantity(metrics.activeProducts)}
            hint={metrics.archivedProducts > 0 ? `${formatQuantity(metrics.archivedProducts)} archived` : undefined}
            href="/products"
          />
          <Metric label="Active categories" value={formatQuantity(metrics.activeCategories)} href="/categories" />
          <Metric label="Active suppliers" value={formatQuantity(metrics.activeSuppliers)} href="/suppliers" />
        </div>
        <p className={`${card} px-4 py-3 text-sm text-slate-600`}>
          Sales, purchases, expenses, cost of goods sold and profit will appear here once those modules are added.
          They are not shown yet, so no figure on this page is a placeholder.
        </p>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="low-stock-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 id="low-stock-heading" className="text-lg font-semibold">
              Low stock
            </h2>
            <Link href="/products?stock=low&sort=quantity" className={button.link}>
              View all
            </Link>
          </div>
          {lowStock.length === 0 ? (
            <EmptyState title="No products at or below their minimum stock" />
          ) : (
            <div className={table.wrapper}>
              <table className={table.table}>
                <thead className="bg-slate-50">
                  <tr>
                    <th scope="col" className={table.th}>Product</th>
                    <th scope="col" className={table.thRight}>Qty</th>
                    <th scope="col" className={table.thRight}>Min.</th>
                    <th scope="col" className={table.th}>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lowStock.map((p) => (
                    <tr key={p.id}>
                      <td className={table.td}>
                        <Link href={`/products/${p.id}`} className="font-medium text-slate-900 hover:underline">
                          {p.name}
                        </Link>
                        <div className="font-mono text-xs text-slate-500">{p.sku}</div>
                      </td>
                      <td className={`${table.tdRight} font-semibold`}>{formatQuantity(p.quantity)}</td>
                      <td className={table.tdRight}>{formatQuantity(p.minStockLevel)}</td>
                      <td className={table.td}>
                        <StockBadge status={p.stockStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="report-heading" className={`${card} h-fit p-5`}>
          <h2 id="report-heading" className="text-sm font-medium text-slate-500">
            Daily WhatsApp report
          </h2>
          {settings ? (
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">Status</dt>
                <dd className="font-medium">{settings.reportEnabled ? "Enabled" : "Disabled"}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">Send time</dt>
                <dd className="font-medium">{settings.reportTime} (Addis Ababa)</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-3 text-sm text-amber-700" role="status">
              Settings have not been initialized. Run <code className="font-mono">pnpm db:seed</code>.
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="movements-heading" className="space-y-3">
        <h2 id="movements-heading" className="text-lg font-semibold">
          Recent stock movements
        </h2>
        {recentMovements.length === 0 ? (
          <EmptyState title="No stock movements yet">Creating a product records its opening stock here.</EmptyState>
        ) : (
          <MovementTable movements={recentMovements} showProduct />
        )}
      </section>
    </div>
  );
}

function Metric({ label, value, hint, href, warn = false }: { label: string; value: string; hint?: string; href?: string; warn?: boolean }) {
  const body = (
    <>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${warn ? "text-amber-800" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </>
  );
  const className = `${card} block p-5 ${warn ? "border-amber-300 bg-amber-50" : ""}`;
  return href ? (
    <Link href={href} className={`${className} hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
