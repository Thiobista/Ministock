"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useState } from "react";
import { issuesToFieldErrors, LineError, RemoveLineButton, type RowBase, useLineRows } from "@/components/line-items";
import { FormError, SelectField, TextAreaField, TextField } from "@/components/ui/form-fields";
import { button, card, input, table } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { useSubmission } from "@/components/ui/use-submission";
import { callApi } from "@/lib/api-client";
import { formatBusinessDate } from "@/lib/dates";
import { formatAmount, formatMoney, formatQuantity, multiplyMoney, sumMoney } from "@/lib/money";
import { MAX_TRANSACTION_ITEMS, purchaseCreateSchema } from "@/lib/validation/transactions";

interface ProductOption {
  id: string;
  name: string;
  sku: string;
  quantity: number;
  costPrice: string;
}

interface PurchaseRow extends RowBase {
  unitCost: string;
}

interface PurchaseFormProps {
  suppliers: { id: string; name: string }[];
  products: ProductOption[];
  /** Current business date (Addis Ababa), "YYYY-MM-DD". */
  today: string;
}

/**
 * Record a purchase: edit lines → review → confirm. Line and grand totals
 * shown here are previews (exact BigInt-cent arithmetic); the server
 * recalculates everything and is the only authority.
 */
export function PurchaseForm({ suppliers, products, today }: PurchaseFormProps) {
  const router = useRouter();
  const notify = useToast();
  const submission = useSubmission();
  const blank = useCallback(() => ({ productId: "", quantity: "", unitCost: "" }), []);
  const { rows, update, add, remove } = useLineRows<PurchaseRow>(blank);
  const [supplierId, setSupplierId] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [step, setStep] = useState<"edit" | "review">("edit");
  // One idempotency key per reviewed purchase: a retried confirm is recorded once.
  const [requestId, setRequestId] = useState<string | null>(null);

  const productById = new Map(products.map((p) => [p.id, p]));
  const lineTotals = rows.map((row) => (/^\d+$/.test(row.quantity.trim()) ? multiplyMoney(row.unitCost, Number(row.quantity)) : null));
  const grandTotal = sumMoney(lineTotals.filter((t): t is string => t !== null));
  const errors = submission.fieldErrors;

  function payload(clientRequestId: string) {
    return {
      supplierId: supplierId || null,
      purchaseDate,
      notes,
      items: rows.map((row) => ({ productId: row.productId, quantity: row.quantity.trim(), unitCost: row.unitCost })),
      clientRequestId,
    };
  }

  function selectProduct(row: PurchaseRow, productId: string) {
    const product = productById.get(productId);
    // Prefill with the current cost price; the admin enters what was actually paid.
    update(row.key, { productId, unitCost: row.unitCost || product?.costPrice || "" });
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = crypto.randomUUID();
    const parsed = purchaseCreateSchema.safeParse(payload(key));
    submission.setFormError(null);
    if (!parsed.success) {
      const fieldErrors = issuesToFieldErrors(parsed.error.issues);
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
      callApi<{ purchase: { id: string; reference: string }; replayed: boolean }>("/api/purchases", {
        method: "POST",
        body: payload(requestId),
      }),
    );
    if (!result) return;
    if (result.ok) {
      const { purchase, replayed } = result.data;
      notify(replayed ? `${purchase.reference} was already recorded.` : `Purchase ${purchase.reference} recorded. Stock updated.`);
      router.push(`/purchases/${purchase.id}`);
      router.refresh();
      return;
    }
    if (result.status === 401) return;
    // Business-rule errors (archived product, …) carry a specific message.
    if (result.code !== "VALIDATION_FAILED") submission.setFormError(result.message);
    else if (result.fieldErrors.items) submission.setFormError(result.fieldErrors.items);
    setStep("edit");
  }

  if (step === "review") {
    const supplierName = suppliers.find((s) => s.id === supplierId)?.name;
    return (
      <section className={`${card} space-y-4 p-5`} aria-labelledby="review-heading">
        <div>
          <h2 id="review-heading" className="text-lg font-semibold">
            Confirm purchase
          </h2>
          <p className="text-sm text-slate-600">
            {formatBusinessDate(purchaseDate)} · {supplierName ?? "No supplier"}
          </p>
        </div>
        <FormError message={submission.formError} />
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
              {rows.map((row, i) => {
                const product = productById.get(row.productId);
                return (
                  <tr key={row.key}>
                    <td className={table.td}>
                      {product?.name} <span className="font-mono text-xs text-slate-500">{product?.sku}</span>
                    </td>
                    <td className={table.tdRight}>{formatQuantity(Number(row.quantity))}</td>
                    <td className={table.tdRight}>{formatAmount(row.unitCost)}</td>
                    <td className={table.tdRight}>{formatAmount(lineTotals[i] ?? "0")}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-slate-50">
              <tr>
                <th scope="row" colSpan={3} className={table.thRight}>Purchase total</th>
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
          Confirming adds these quantities to stock and sets each product&apos;s current cost price to the unit cost
          entered. Recorded purchases are permanent and cannot be edited or deleted.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className={button.secondary} onClick={() => setStep("edit")} disabled={submission.pending}>
            Back
          </button>
          <button type="button" className={button.primary} onClick={confirm} disabled={submission.pending}>
            {submission.pending ? "Saving…" : "Confirm purchase"}
          </button>
        </div>
      </section>
    );
  }

  return (
    <form onSubmit={review} noValidate className="space-y-6">
      <FormError message={submission.formError} />
      <div className={`${card} grid gap-4 p-5 sm:grid-cols-2`}>
        <SelectField
          id="supplierId"
          label="Supplier"
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
          placeholder="No supplier"
          error={errors.supplierId}
          hint={suppliers.length === 0 ? <Link href="/suppliers" className="underline">Add a supplier</Link> : undefined}
        />
        <TextField
          id="purchaseDate"
          label="Purchase date"
          type="date"
          required
          max={today}
          value={purchaseDate}
          onChange={(e) => setPurchaseDate(e.target.value)}
          error={errors.purchaseDate}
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
        <div className="hidden grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_auto] gap-3 text-xs font-semibold tracking-wide text-slate-500 uppercase md:grid">
          <span>Product</span>
          <span>Quantity</span>
          <span>Unit cost (ETB)</span>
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
                className="grid grid-cols-2 gap-3 border-b border-slate-100 pb-3 last:border-b-0 md:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_auto] md:items-start"
              >
                <div className="col-span-2 md:col-span-1">
                  <label htmlFor={`p-${row.key}`} className="text-xs font-medium text-slate-600 md:sr-only">
                    Product, line {i + 1}
                  </label>
                  <select
                    id={`p-${row.key}`}
                    className={`${input} md:mt-0`}
                    value={row.productId}
                    onChange={(e) => selectProduct(row, e.target.value)}
                    aria-invalid={err("productId") ? true : undefined}
                    aria-describedby={err("productId") ? `p-${row.key}-error` : undefined}
                  >
                    <option value="">Select a product…</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id} disabled={taken.has(p.id)}>
                        {p.name} ({p.sku})
                      </option>
                    ))}
                  </select>
                  {product && !err("productId") && (
                    <p className="mt-1 text-xs text-slate-500">
                      In stock: {formatQuantity(product.quantity)} · current cost {formatAmount(product.costPrice)}
                    </p>
                  )}
                  <LineError id={`p-${row.key}-error`} message={err("productId")} />
                </div>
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
                    step={1}
                    value={row.quantity}
                    onChange={(e) => update(row.key, { quantity: e.target.value })}
                    aria-invalid={err("quantity") ? true : undefined}
                    aria-describedby={err("quantity") ? `q-${row.key}-error` : undefined}
                  />
                  <LineError id={`q-${row.key}-error`} message={err("quantity")} />
                </div>
                <div>
                  <label htmlFor={`c-${row.key}`} className="text-xs font-medium text-slate-600 md:sr-only">
                    Unit cost, line {i + 1}
                  </label>
                  <input
                    id={`c-${row.key}`}
                    className={`${input} md:mt-0`}
                    inputMode="decimal"
                    placeholder="0.00"
                    value={row.unitCost}
                    onChange={(e) => update(row.key, { unitCost: e.target.value })}
                    aria-invalid={err("unitCost") ? true : undefined}
                    aria-describedby={err("unitCost") ? `c-${row.key}-error` : undefined}
                  />
                  <LineError id={`c-${row.key}-error`} message={err("unitCost")} />
                </div>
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
            Purchase total: <strong className="text-lg tabular-nums text-slate-900">{formatMoney(grandTotal)}</strong>
          </p>
        </div>
      </fieldset>

      <div className={`${card} p-5`}>
        <TextAreaField id="notes" label="Notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} error={errors.notes} />
      </div>

      <div className="flex justify-end gap-2">
        <Link href="/purchases" className={button.secondary}>
          Cancel
        </Link>
        <button type="submit" className={button.primary} disabled={products.length === 0}>
          Review purchase
        </button>
      </div>
    </form>
  );
}
