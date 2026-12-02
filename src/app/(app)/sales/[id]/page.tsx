import type { Metadata } from "next";
import Link from "next/link";
import { DetailItem, loadByIdOr404, StatCard } from "@/components/transaction-detail";
import { card, table } from "@/components/ui/styles";
import { formatBusinessDate, formatBusinessDateTime } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity } from "@/lib/money";
import { requireAdmin } from "@/server/auth/current-admin";
import { getSale } from "@/server/transactions/sales";

export const metadata: Metadata = { title: "Sale" };

/**
 * A recorded sale exactly as stored: unit price and unit cost snapshots taken
 * at the time of sale. Current product prices are never shown here.
 */
export default async function SaleDetailPage({ params }: PageProps<"/sales/[id]">) {
  await requireAdmin();
  const sale = await loadByIdOr404(params, getSale);
  const profitTone = sale.grossProfit.startsWith("-") ? "negative" : "positive";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/sales" className="hover:underline">
          Sales
        </Link>{" "}
        / <span className="text-slate-900">{sale.reference}</span>
      </nav>

      <div>
        <h1 className="font-mono text-2xl font-semibold tracking-tight">{sale.reference}</h1>
        <p className="mt-1 text-sm text-slate-600">Sold {formatBusinessDate(sale.saleDate)}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Revenue" value={formatMoney(sale.totalAmount)} />
        <StatCard label="Cost of goods sold" value={formatMoney(sale.totalCost)} />
        <StatCard label="Gross profit" value={formatMoney(sale.grossProfit)} tone={profitTone} />
      </div>

      <section className="space-y-3" aria-labelledby="items-heading">
        <div>
          <h2 id="items-heading" className="text-lg font-semibold">
            Items
          </h2>
          <p className="text-sm text-slate-600">Prices and costs as recorded at the time of sale.</p>
        </div>
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Product</th>
                <th scope="col" className={table.thRight}>Quantity</th>
                <th scope="col" className={table.thRight}>Unit price</th>
                <th scope="col" className={table.thRight}>Line total</th>
                <th scope="col" className={table.thRight}>Unit cost</th>
                <th scope="col" className={table.thRight}>Cost total</th>
                <th scope="col" className={table.thRight}>Gross profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sale.items.map((item) => (
                <tr key={item.id}>
                  <td className={table.td}>
                    <Link href={`/products/${item.productId}`} className="font-medium text-slate-900 hover:underline">
                      {item.productName}
                    </Link>
                    <div className="font-mono text-xs text-slate-500">{item.productSku}</div>
                  </td>
                  <td className={table.tdRight}>{formatQuantity(item.quantity)}</td>
                  <td className={table.tdRight}>{formatAmount(item.unitPrice)}</td>
                  <td className={`${table.tdRight} font-medium text-slate-900`}>{formatAmount(item.lineTotal)}</td>
                  <td className={table.tdRight}>{formatAmount(item.unitCost)}</td>
                  <td className={table.tdRight}>{formatAmount(item.costTotal)}</td>
                  <td className={table.tdRight}>{formatAmount(item.grossProfit)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50">
              <tr>
                <th scope="row" colSpan={3} className={table.thRight}>Totals (ETB)</th>
                <td className={`${table.tdRight} font-semibold text-slate-900`}>{formatAmount(sale.totalAmount)}</td>
                <td />
                <td className={`${table.tdRight} font-semibold text-slate-900`}>{formatAmount(sale.totalCost)}</td>
                <td className={`${table.tdRight} font-semibold text-slate-900`}>{formatAmount(sale.grossProfit)}</td>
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
          <DetailItem label="Notes">{sale.notes ?? <span className="text-slate-400">None</span>}</DetailItem>
          <DetailItem label="Lines">{formatQuantity(sale.itemCount)}</DetailItem>
          <DetailItem label="Recorded">{formatBusinessDateTime(new Date(sale.createdAt))}</DetailItem>
          <DetailItem label="Recorded by">{sale.createdBy ?? "—"}</DetailItem>
        </dl>
        <p className="mt-4 text-xs text-slate-500">
          Sales are permanent. Each line removed its quantity from stock through a SALE stock movement.
        </p>
      </section>
    </div>
  );
}
