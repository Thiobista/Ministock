import Link from "next/link";
import { MovementTypeBadge, SignedQuantity } from "@/components/ui/display";
import { table } from "@/components/ui/styles";
import { formatBusinessDateTime } from "@/lib/dates";
import type { StockMovementDto } from "@/server/inventory/stock";

/** Read-only stock ledger table (newest first). */
export function MovementTable({ movements, showProduct = false }: { movements: StockMovementDto[]; showProduct?: boolean }) {
  return (
    <div className={table.wrapper}>
      <table className={table.table}>
        <thead className="bg-slate-50">
          <tr>
            <th scope="col" className={table.th}>Date (Addis Ababa)</th>
            {showProduct && <th scope="col" className={table.th}>Product</th>}
            <th scope="col" className={table.th}>Type</th>
            <th scope="col" className={table.thRight}>Change</th>
            <th scope="col" className={table.thRight}>Quantity after</th>
            <th scope="col" className={table.th}>Reason</th>
            <th scope="col" className={table.th}>By</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {movements.map((m) => (
            <tr key={m.id}>
              <td className={`${table.td} whitespace-nowrap`}>{formatBusinessDateTime(new Date(m.createdAt))}</td>
              {showProduct && (
                <td className={table.td}>
                  <Link href={`/products/${m.productId}`} className="font-medium text-slate-900 hover:underline">
                    {m.productName}
                  </Link>
                  <div className="font-mono text-xs text-slate-500">{m.productSku}</div>
                </td>
              )}
              <td className={table.td}>
                <MovementTypeBadge type={m.type} />
              </td>
              <td className={table.tdRight}>
                <SignedQuantity value={m.quantityChange} />
              </td>
              <td className={`${table.tdRight} font-medium text-slate-900`}>{m.quantityAfter.toLocaleString("en-US")}</td>
              <td className={`${table.td} max-w-xs`}>
                {m.reason ?? (m.type === "OPENING" ? <span className="text-slate-500">Opening balance</span> : <span className="text-slate-400">—</span>)}
              </td>
              <td className={`${table.td} text-xs text-slate-500`}>{m.createdBy ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
