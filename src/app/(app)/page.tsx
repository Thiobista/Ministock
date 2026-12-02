import type { Metadata } from "next";
import Link from "next/link";
import { MovementTable } from "@/components/movement-table";
import { EmptyState, StockBadge } from "@/components/ui/display";
import { button, card, table } from "@/components/ui/styles";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { requireAdmin } from "@/server/auth/current-admin";
import { getRecentExpenses } from "@/server/expenses/expenses";
import { getInventoryMetrics, getLowStockProducts, getRecentMovements } from "@/server/inventory/dashboard";
import { getSettings } from "@/server/settings";
import { type FinancialTotals, getFinancialMetrics, getRecentPurchases, getRecentSales } from "@/server/transactions/financials";
import { paymentMethodLabel } from "./expenses/expense-badges";

export const metadata: Metadata = { title: "Dashboard" };

/**
 * Dashboard: live figures from the database only, no placeholder numbers.
 * Sales figures use the historical price/cost snapshots recorded on each sale.
 * Net profit = gross profit − operating expenses (voided expenses excluded).
 * Purchases are shown as inventory acquisitions and are never subtracted from profit.
 */
export default async function DashboardPage() {
  await requireAdmin();
  const [metrics, financials, lowStock, recentMovements, recentSales, recentPurchases, recentExpenses, settings] = await Promise.all([
    getInventoryMetrics(),
    getFinancialMetrics(),
    getLowStockProducts(8),
    getRecentMovements(8),
    getRecentSales(5),
    getRecentPurchases(5),
    getRecentExpenses(5),
    getSettings(),
  ]);

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{settings?.businessName ?? "MiniStock"}</h1>
        <p className="mt-1 text-sm text-slate-600">
          Sales, expenses, purchases and inventory overview. Amounts in ETB. Today is {formatBusinessDate(financials.businessDate)} (Addis Ababa).
        </p>
      </div>

      <section aria-labelledby="sales-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="sales-heading" className="text-lg font-semibold">
            Profit
          </h2>
          <div className="flex flex-wrap gap-2">
            <Link href="/sales/new" className={button.primary}>
              New sale
            </Link>
            <Link href="/purchases/new" className={button.secondary}>
              New purchase
            </Link>
            <Link href="/expenses/new" className={button.secondary}>
              New expense
            </Link>
          </div>
        </div>
        <FinancialRow title="Today" totals={financials.today} />
        <FinancialRow title={`This month (since ${formatBusinessDate(financials.monthStart)})`} totals={financials.thisMonth} />
        <FinancialRow title="All time" totals={financials.allTime} />
        <p className="text-xs text-slate-500">
          Gross profit = revenue − cost of goods sold (unit cost recorded at the time of each sale). Net profit = gross
          profit − operating expenses (voided expenses excluded). Purchases add to inventory and are never subtracted from
          profit.
        </p>
      </section>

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
        <p className="text-xs text-slate-500">Inventory figures include active products only.</p>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="recent-sales-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 id="recent-sales-heading" className="text-lg font-semibold">
              Recent sales
            </h2>
            <Link href="/sales" className={button.link}>
              View all
            </Link>
          </div>
          {recentSales.length === 0 ? (
            <EmptyState title="No sales yet">
              <Link href="/sales/new" className="underline">
                Record a sale
              </Link>
            </EmptyState>
          ) : (
            <div className={table.wrapper}>
              <table className={table.table}>
                <thead className="bg-slate-50">
                  <tr>
                    <th scope="col" className={table.th}>Reference</th>
                    <th scope="col" className={table.th}>Date</th>
                    <th scope="col" className={table.thRight}>Items</th>
                    <th scope="col" className={table.thRight}>Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentSales.map((s) => (
                    <tr key={s.id}>
                      <td className={table.td}>
                        <Link href={`/sales/${s.id}`} className="font-mono font-medium text-slate-900 hover:underline">
                          {s.reference}
                        </Link>
                      </td>
                      <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(s.saleDate)}</td>
                      <td className={table.tdRight}>{formatQuantity(s.itemCount)}</td>
                      <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(s.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="recent-purchases-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 id="recent-purchases-heading" className="text-lg font-semibold">
              Recent purchases
            </h2>
            <Link href="/purchases" className={button.link}>
              View all
            </Link>
          </div>
          {recentPurchases.length === 0 ? (
            <EmptyState title="No purchases yet">
              <Link href="/purchases/new" className="underline">
                Record a purchase
              </Link>
            </EmptyState>
          ) : (
            <div className={table.wrapper}>
              <table className={table.table}>
                <thead className="bg-slate-50">
                  <tr>
                    <th scope="col" className={table.th}>Reference</th>
                    <th scope="col" className={table.th}>Date</th>
                    <th scope="col" className={table.th}>Supplier</th>
                    <th scope="col" className={table.thRight}>Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentPurchases.map((p) => (
                    <tr key={p.id}>
                      <td className={table.td}>
                        <Link href={`/purchases/${p.id}`} className="font-mono font-medium text-slate-900 hover:underline">
                          {p.reference}
                        </Link>
                      </td>
                      <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(p.purchaseDate)}</td>
                      <td className={table.td}>{p.supplierName ?? <span className="text-slate-400">—</span>}</td>
                      <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(p.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section aria-labelledby="recent-expenses-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="recent-expenses-heading" className="text-lg font-semibold">
            Recent expenses
          </h2>
          <Link href="/expenses" className={button.link}>
            View all
          </Link>
        </div>
        {recentExpenses.length === 0 ? (
          <EmptyState title="No expenses yet">
            <Link href="/expenses/new" className="underline">
              Record an expense
            </Link>
          </EmptyState>
        ) : (
          <div className={table.wrapper}>
            <table className={table.table}>
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className={table.th}>Date</th>
                  <th scope="col" className={table.th}>Description</th>
                  <th scope="col" className={table.th}>Category</th>
                  <th scope="col" className={table.th}>Payment</th>
                  <th scope="col" className={table.thRight}>Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentExpenses.map((e) => (
                  <tr key={e.id}>
                    <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDate(e.expenseDate)}</td>
                    <td className={`${table.td} max-w-xs`}>
                      <Link href={`/expenses/${e.id}`} className="font-medium text-slate-900 hover:underline">
                        {e.description}
                      </Link>
                    </td>
                    <td className={table.td}>{e.categoryName}</td>
                    <td className={`${table.td} whitespace-nowrap`}>{paymentMethodLabel(e.paymentMethod)}</td>
                    <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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

function FinancialRow({ title, totals }: { title: string; totals: FinancialTotals }) {
  const plural = (n: number, word: string) => `${formatQuantity(n)} ${word}${n === 1 ? "" : "s"}`;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-slate-500">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Metric label="Sales revenue" value={formatMoney(totals.revenue)} hint={plural(totals.salesCount, "sale")} href="/sales" />
        <Metric label="Cost of goods sold" value={formatMoney(totals.cogs)} />
        <Metric label="Gross profit" value={formatMoney(totals.grossProfit)} warn={totals.grossProfit.startsWith("-")} />
        <Metric label="Expenses" value={formatMoney(totals.expensesTotal)} hint={plural(totals.expensesCount, "expense")} href="/expenses" />
        <Metric label="Net profit" value={formatMoney(totals.netProfit)} hint="Gross profit − expenses" warn={totals.netProfit.startsWith("-")} />
        <Metric label="Purchases" value={formatMoney(totals.purchasesTotal)} hint={plural(totals.purchasesCount, "purchase")} href="/purchases" />
      </div>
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
