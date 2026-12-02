"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useState } from "react";
import { issuesToFieldErrors, LineError, RemoveLineButton, type RowBase, useLineRows } from "@/components/line-items";
import { FormError, TextAreaField, TextField } from "@/components/ui/form-fields";
import { button, card, input, table } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { useSubmission } from "@/components/ui/use-submission";
import { callApi } from "@/lib/api-client";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity, multiplyMoney, sumMoney } from "@/lib/money";
import { MAX_TRANSACTION_ITEMS, saleCreateSchema } from "@/lib/validation/transactions";

interface ProductOption {
  id: string;
  name: string;
  sku: string;
  quantity: number;
  sellingPrice: string;
}

interface SaleFormProps {
  products: ProductOption[];
  /** Current business date (Addis Ababa), "YYYY-MM-DD". */
  today: string;
}

/**
 * Record a sale: edit lines → review → confirm. Prices shown are the products'
 * current selling prices and stock levels as of page load; the server re-reads
 * both under a row lock, recalculates every total and rejects the whole sale
 * if any line exceeds the stock available at that moment.
 */
export function SaleForm({ products, today }: SaleFormProps) {
  const router = useRouter();
  const notify = useToast();
  const submission = useSubmission();
  const blank = useCallback(() => ({ productId: "", quantity: "" }), []);
  const { rows, update, add, remove } = useLineRows<RowBase>(blank);
  const [saleDate, setSaleDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [step, setStep] = useState<"edit" | "review">("edit");
  // One idempotency key per reviewed sale: a retried confirm is recorded once.
  const [requestId, setRequestId] = useState<string | null>(null);

  const productById = new Map(products.map((p) => [p.id, p]));
  const lineTotals = rows.map((row) => {
    const product = productById.get(row.productId);
    return product && /^\d+$/.test(row.quantity.trim()) ? multiplyMoney(product.sellingPrice, Number(row.quantity)) : null;
  });
  const grandTotal = sumMoney(lineTotals.filter((t): t is string => t !== null));
  const errors = submission.fieldErrors;

  function payload(clientRequestId: string) {
    return {
      saleDate,
      notes,
      items: rows.map((row) => ({ productId: row.productId, quantity: row.quantity.trim() })),
      clientRequestId,
    };
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = crypto.randomUUID();
    const parsed = saleCreateSchema.safeParse(payload(key));
    const fieldErrors = parsed.success ? {} : issuesToFieldErrors(parsed.error.issues);
    // Usability check only; the server enforces stock atomically.
    rows.forEach((row, i) => {
      const product = productById.get(row.productId);
      const quantity = Number(row.quantity);
      const field = `items.${i}.quantity`;
      if (product && Number.isInteger(quantity) && quantity > product.quantity && !fieldErrors[field]) {
        fieldErrors[field] = product.quantity === 0 ? "This product is out of stock." : `Only ${formatQuantity(product.quantity)} in stock.`;
      }
    });
    submission.setFormError(null);
    if (Object.keys(fieldErrors).length > 0) {
      submission.setFieldErrors(fieldErrors);
      submission.setFormError(fieldErrors.items ?? "Please correct the highlighted fields.");
      return;
    }
    submission.setFieldErrors({});
    setRequestId(key);
    setStep("review");
  }

  async function confirm() {
    if (!requestId) return;
    const result = await submission.run(() =>
      callApi<{ sale: { id: string; reference: string }; replayed: boolean }>("/api/sales", {
        method: "POST",
        body: payload(requestId),
      }),
    );
    if (!result) return;
    if (result.ok) {
      const { sale, replayed } = result.data;
      notify(replayed ? `${sale.reference} was already recorded.` : `Sale ${sale.reference} recorded. Stock updated.`);
      router.push(`/sales/${sale.id}`);
      router.refresh();
      return;
    }
    if (result.status === 401) return;
    // e.g. INSUFFICIENT_STOCK: "Not enough stock for Coke: 3 available, 5 requested."
    if (result.code !== "VALIDATION_FAILED") submission.setFormError(result.message);
    else if (result.fieldErrors.items) submission.setFormError(result.fieldErrors.items);
    setStep("edit");
    // Stock or prices may have changed since the page loaded.
    if (result.code === "INSUFFICIENT_STOCK" || result.code === "PRODUCT_ARCHIVED") router.refresh();
  }

  if (step === "review") {
    return (
      <section className={`${card} space-y-4 p-5`} aria-labelledby="review-heading">
        <div>
          <h2 id="review-heading" className="text-lg font-semibold">
            Confirm sale
          </h2>
          <p className="text-sm text-slate-600">{formatBusinessDate(saleDate)}</p>
        </div>
        <FormError message={submission.formError} />
        <div className={table.wrapper}>
          <table className={table.table}>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={table.th}>Product</th>
                <th scope="col" className={table.thRight}>Quantity</th>
                <th scope="col" className={table.thRight}>Unit price</th>
                <th scope="col" className={table.thRight}>Line total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, i) => {
                const product = productById.get(row.productId);
                return (
                  <tr key={row.key}>
                    <td className={table.td}>
                      {product?.name} <span className="font-mono text-xs text-slate-500">{product?.sku}</span>
                    </td>
                    <td className={table.tdRight}>{formatQuantity(Number(row.quantity))}</td>
                    <td className={table.tdRight}>{formatAmount(product?.sellingPrice ?? "0")}</td>
                    <td className={table.tdRight}>{formatAmount(lineTotals[i] ?? "0")}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-slate-50">
              <tr>
                <th scope="row" colSpan={3} className={table.thRight}>Sale total</th>
                <td className={`${table.tdRight} font-semibold text-slate-900`}>{formatMoney(grandTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {notes.trim() && (
          <p className="text-sm text-slate-700">
            <span className="font-medium">Notes:</span> {notes.trim()}
          </p>
        )}
        <p className="text-xs text-slate-500">
          Confirming removes these quantities from stock. Prices are the current selling prices; the recorded sale keeps
          them even if prices change later. Recorded sales are permanent and cannot be edited or deleted.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className={button.secondary} onClick={() => setStep("edit")} disabled={submission.pending}>
            Back
          </button>
          <button type="button" className={button.primary} onClick={confirm} disabled={submission.pending}>
            {submission.pending ? "Saving…" : "Confirm sale"}
          </button>
        </div>
      </section>
    );
  }

  return (
    <form onSubmit={review} noValidate className="space-y-6">
      <FormError message={submission.formError} />
      <div className={`${card} grid gap-4 p-5 sm:grid-cols-2`}>
        <TextField
          id="saleDate"
          label="Sale date"
          type="date"
          required
          max={today}
          value={saleDate}
          onChange={(e) => setSaleDate(e.target.value)}
          error={errors.saleDate}
        />
      </div>

      <fieldset className={`${card} space-y-3 p-5`}>
        <legend className="sr-only">Items</legend>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Items</h2>
          <span className="text-xs text-slate-500">
            {rows.length} of {MAX_TRANSACTION_ITEMS} lines
          </span>
        </div>
        <div className="hidden grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_auto] gap-3 text-xs font-semibold tracking-wide text-slate-500 uppercase md:grid">
          <span>Product</span>
          <span className="text-right">Available</span>
          <span>Quantity</span>
          <span className="text-right">Unit price</span>
          <span className="text-right">Line total</span>
          <span className="w-18" />
        </div>
        <ol className="space-y-3">
          {rows.map((row, i) => {
            const taken = new Set(rows.filter((r) => r.key !== row.key).map((r) => r.productId));
            const product = productById.get(row.productId);
            const err = (field: string) => errors[`items.${i}.${field}`];
            return (
              <li
                key={row.key}
                className="grid grid-cols-2 gap-3 border-b border-slate-100 pb-3 last:border-b-0 md:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_auto] md:items-start"
              >
                <div className="col-span-2 md:col-span-1">
                  <label htmlFor={`p-${row.key}`} className="text-xs font-medium text-slate-600 md:sr-only">
                    Product, line {i + 1}
                  </label>
                  <select
                    id={`p-${row.key}`}
                    className={`${input} md:mt-0`}
                    value={row.productId}
                    onChange={(e) => update(row.key, { productId: e.target.value })}
                    aria-invalid={err("productId") ? true : undefined}
                    aria-describedby={err("productId") ? `p-${row.key}-error` : undefined}
                  >
                    <option value="">Select a product…</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id} disabled={taken.has(p.id) || p.quantity === 0}>
                        {p.name} ({p.sku}){p.quantity === 0 ? " · out of stock" : ""}
                      </option>
                    ))}
                  </select>
                  <LineError id={`p-${row.key}-error`} message={err("productId")} />
                </div>
                <p className="self-center text-sm tabular-nums text-slate-700 md:text-right">
                  <span className="text-xs text-slate-500 md:sr-only">Available: </span>
                  {product ? formatQuantity(product.quantity) : "—"}
                </p>
                <div>
                  <label htmlFor={`q-${row.key}`} className="text-xs font-medium text-slate-600 md:sr-only">
                    Quantity, line {i + 1}
                  </label>
                  <input
                    id={`q-${row.key}`}
                    className={`${input} md:mt-0`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={product?.quantity}
                    step={1}
                    value={row.quantity}
                    onChange={(e) => update(row.key, { quantity: e.target.value })}
                    aria-invalid={err("quantity") ? true : undefined}
                    aria-describedby={err("quantity") ? `q-${row.key}-error` : undefined}
                  />
                  <LineError id={`q-${row.key}-error`} message={err("quantity")} />
                </div>
                <p className="self-center text-sm tabular-nums text-slate-700 md:text-right">
                  <span className="text-xs text-slate-500 md:sr-only">Unit price: </span>
                  {product ? formatAmount(product.sellingPrice) : "—"}
                </p>
                <p className="self-center text-right text-sm font-medium tabular-nums text-slate-900" aria-label={`Line ${i + 1} total`}>
                  {lineTotals[i] ? formatAmount(lineTotals[i]) : "—"}
                </p>
                <div className="self-center text-right">
                  <RemoveLineButton line={i + 1} onClick={() => remove(row.key)} disabled={rows.length === 1} />
                </div>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-col gap-3 border-t border-slate-200 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            className={button.secondary}
            onClick={add}
            disabled={rows.length >= MAX_TRANSACTION_ITEMS || rows.length >= products.length}
          >
            Add line
          </button>
          <p className="text-sm text-slate-700" aria-live="polite">
            Sale total: <strong className="text-lg tabular-nums text-slate-900">{formatMoney(grandTotal)}</strong>
          </p>
        </div>
        <p className="text-xs text-slate-500">
          Unit prices are the products&apos; current selling prices (change them on the product page). The server
          recalculates all amounts when the sale is recorded.
        </p>
      </fieldset>

      <div className={`${card} p-5`}>
        <TextAreaField id="notes" label="Notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} error={errors.notes} />
      </div>

      <div className="flex justify-end gap-2">
        <Link href="/sales" className={button.secondary}>
          Cancel
        </Link>
        <button type="submit" className={button.primary} disabled={products.length === 0}>
          Review sale
        </button>
      </div>
    </form>
  );
}
