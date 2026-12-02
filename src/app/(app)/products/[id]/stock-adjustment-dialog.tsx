"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { FormError, TextAreaField, TextField } from "@/components/ui/form-fields";
import { button } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { useSubmission } from "@/components/ui/use-submission";
import { callApi } from "@/lib/api-client";
import { stockAdjustmentSchema } from "@/lib/validation/inventory";

interface StockAdjustmentDialogProps {
  product: { id: string; name: string; sku: string; quantity: number };
}

type Direction = "add" | "remove";

/**
 * Two-step stock adjustment: enter the change and a reason, review the
 * resulting quantity, then confirm. The server re-checks everything (the
 * quantity shown here may be outdated) and rejects negative stock.
 */
export function StockAdjustmentDialog({ product }: StockAdjustmentDialogProps) {
  const router = useRouter();
  const notify = useToast();
  const submission = useSubmission();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [direction, setDirection] = useState<Direction>("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  // One idempotency key per reviewed adjustment: a retried confirm is applied once.
  const [requestId, setRequestId] = useState<string | null>(null);

  const units = /^\d+$/.test(amount.trim()) ? Number(amount.trim()) : NaN;
  const change = Number.isFinite(units) ? (direction === "add" ? units : -units) : NaN;
  const resulting = Number.isFinite(change) ? product.quantity + change : NaN;
  const wouldBeNegative = Number.isFinite(resulting) && resulting < 0;

  function openDialog() {
    submission.reset();
    setStep("edit");
    setDirection("add");
    setAmount("");
    setReason("");
    setRequestId(null);
    setOpen(true);
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: Record<string, string> = {};
    if (!Number.isFinite(units) || units <= 0) errors.amount = "Enter a whole number greater than zero.";
    else if (wouldBeNegative) errors.amount = `You can remove at most ${product.quantity} unit${product.quantity === 1 ? "" : "s"}.`;
    const parsed = stockAdjustmentSchema.safeParse({ quantityChange: Number.isFinite(change) ? change : 0, reason });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "reason" && !errors.reason) errors.reason = issue.message;
        if (issue.path[0] === "quantityChange" && !errors.amount) errors.amount = issue.message;
      }
    }
    submission.setFieldErrors(errors);
    submission.setFormError(null);
    if (Object.keys(errors).length > 0) return;
    setRequestId(crypto.randomUUID());
    setStep("review");
  }

  async function confirm() {
    if (!requestId) return;
    const result = await submission.run(() =>
      callApi<{ movement: { quantityAfter: number }; replayed: boolean }>(`/api/products/${product.id}/stock-movements`, {
        method: "POST",
        body: { quantityChange: change, reason, clientRequestId: requestId },
      }),
    );
    if (!result) return;
    if (result.ok) {
      notify(`Stock adjusted. ${product.name} now has ${result.data.movement.quantityAfter.toLocaleString("en-US")} units.`);
      setOpen(false);
      router.refresh();
      return;
    }
    // Server-side rejection (e.g. stock changed meanwhile): go back to editing.
    if (result.fieldErrors.quantityChange) submission.setFieldErrors({ amount: result.fieldErrors.quantityChange });
    setStep("edit");
  }

  return (
    <>
      <button type="button" className={button.primary} onClick={openDialog}>
        Adjust stock
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={step === "edit" ? "Adjust stock" : "Confirm adjustment"}
        description={
          <>
            {product.name} <span className="font-mono text-xs">({product.sku})</span>. Current quantity:{" "}
            <strong>{product.quantity.toLocaleString("en-US")}</strong>
          </>
        }
        busy={submission.pending}
      >
        {step === "edit" ? (
          <form onSubmit={review} noValidate className="space-y-4">
            <FormError message={submission.formError} />
            <fieldset>
              <legend className="text-sm font-medium text-slate-700">Change</legend>
              <div className="mt-2 flex gap-4">
                {(["add", "remove"] as const).map((value) => (
                  <label key={value} className="flex items-center gap-2 text-sm">
                    <input type="radio" name="direction" value={value} checked={direction === value} onChange={() => setDirection(value)} />
                    {value === "add" ? "Add stock" : "Remove stock"}
                  </label>
                ))}
              </div>
            </fieldset>
            <TextField
              id="amount"
              label="Quantity"
              required
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              error={submission.fieldErrors.amount}
              autoFocus
            />
            <TextAreaField
              id="reason"
              label="Reason"
              required
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={submission.fieldErrors.reason}
              hint="Recorded permanently in the stock history, e.g. “Damaged in storage” or “Stock count correction”."
            />
            <p className={`rounded-md px-3 py-2 text-sm ${wouldBeNegative ? "bg-red-50 text-red-800" : "bg-slate-50 text-slate-700"}`} aria-live="polite">
              Resulting quantity:{" "}
              <strong>{Number.isFinite(resulting) ? resulting.toLocaleString("en-US") : "—"}</strong>
              {wouldBeNegative && ". Stock cannot go below zero."}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className={button.secondary} onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button type="submit" className={button.primary}>
                Review
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-3 gap-2 rounded-md bg-slate-50 p-4 text-center text-sm">
              <div>
                <dt className="text-slate-500">Current</dt>
                <dd className="text-lg font-semibold tabular-nums">{product.quantity.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Change</dt>
                <dd className={`text-lg font-semibold tabular-nums ${change > 0 ? "text-emerald-700" : "text-red-700"}`}>
                  {change > 0 ? "+" : "−"}
                  {Math.abs(change).toLocaleString("en-US")}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">After</dt>
                <dd className="text-lg font-semibold tabular-nums">{resulting.toLocaleString("en-US")}</dd>
              </div>
            </dl>
            <p className="text-sm text-slate-700">
              <span className="font-medium">Reason:</span> {reason.trim()}
            </p>
            <p className="text-xs text-slate-500">Stock movements are permanent and cannot be edited or deleted afterwards.</p>
            <div className="flex justify-end gap-2">
              <button type="button" className={button.secondary} onClick={() => setStep("edit")} disabled={submission.pending}>
                Back
              </button>
              <button type="button" className={button.primary} onClick={confirm} disabled={submission.pending}>
                {submission.pending ? "Saving…" : "Confirm adjustment"}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
