import type { Metadata } from "next";
import Link from "next/link";
import { DetailItem, loadByIdOr404, StatCard } from "@/components/transaction-detail";
import { card, table } from "@/components/ui/styles";
import { formatBusinessDate, formatBusinessDateTime } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { requireAdmin } from "@/server/auth/current-admin";
import { getPurchase } from "@/server/transactions/purchases";

export const metadata: Metadata = { title: "Purchase" };

/** A recorded purchase exactly as stored: historical cost snapshots, never current product prices. */
export default async function PurchaseDetailPage({ params }: PageProps<"/purchases/[id]">) {
  await requireAdmin();
  const purchase = await loadByIdOr404(params, getPurchase);
  const units = purchase.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/purchases" className="hover:underline">
          Purchases
        </Link>{" "}
        / <span className="text-slate-900">{purchase.reference}</span>
      </nav>

      <div>
        <h1 className="font-mono text-2xl font-semibold tracking-tight">{purchase.reference}</h1>
        <p className="mt-1 text-sm text-slate-600">
          Purchased {formatBusinessDate(purchase.purchaseDate)} · {purchase.supplierName ?? "No supplier"}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Purchase total" value={formatMoney(purchase.totalAmount)} />
        <StatCard label="Lines" value={formatQuantity(purchase.itemCount)} />
        <StatCard label="Units received" value={formatQuantity(units)} />
      </div>

      <section className="space-y-3" aria-labelledby="items-heading">
        <div>
          <h2 id="items-heading" className="text-lg font-semibold">
            Items
          </h2>
          <p className="text-sm text-slate-600">Product names and unit costs as recorded at purchase time.</p>
        </div>
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Product</th>
                <th scope="col" className={table.thRight}>Quantity</th>
                <th scope="col" className={table.thRight}>Unit cost</th>
                <th scope="col" className={table.thRight}>Line total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchase.items.map((item) => (
                <tr key={item.id}>
                  <td className={table.td}>
                    <Link href={`/products/${item.productId}`} className="font-medium text-slate-900 hover:underline">
                      {item.productName}
                    </Link>
                    <div className="font-mono text-xs text-slate-500">{item.productSku}</div>
                  </td>
                  <td className={table.tdRight}>{formatQuantity(item.quantity)}</td>
                  <td className={table.tdRight}>{formatAmount(item.unitCost)}</td>
                  <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50">
              <tr>
                <th scope="row" colSpan={3} className={table.thRight}>Total (ETB)</th>
                <td className={`${table.tdRight} font-semibold text-slate-900`}>{formatAmount(purchase.totalAmount)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section className={`${card} p-5`} aria-labelledby="record-heading">
        <h2 id="record-heading" className="text-sm font-medium text-slate-500">
          Record
        </h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <DetailItem label="Supplier">{purchase.supplierName ?? <span className="text-slate-400">None</span>}</DetailItem>
          <DetailItem label="Notes">{purchase.notes ?? <span className="text-slate-400">None</span>}</DetailItem>
          <DetailItem label="Recorded">{formatBusinessDateTime(new Date(purchase.createdAt))}</DetailItem>
          <DetailItem label="Recorded by">{purchase.createdBy ?? "—"}</DetailItem>
        </dl>
        <p className="mt-4 text-xs text-slate-500">
          Purchases are permanent. Each line added its quantity to stock through a PURCHASE stock movement.
        </p>
      </section>
    </div>
  );
}
