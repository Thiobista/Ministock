"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { z } from "zod";
import { Dialog } from "@/components/ui/dialog";
import { FormError, TextAreaField } from "@/components/ui/form-fields";
import { button } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { firstErrors, useSubmission } from "@/components/ui/use-submission";
import { callApi } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";
import { expenseVoidSchema } from "@/lib/validation/expenses";

/** Void an expense after confirmation, with a required reason. Nothing is deleted. */
export function VoidExpenseDialog({ expense }: { expense: { id: string; reference: string; amount: string; description: string } }) {
  const router = useRouter();
  const notify = useToast();
  const submission = useSubmission();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = expenseVoidSchema.safeParse({ reason });
    if (!parsed.success) {
      submission.setFieldErrors(firstErrors(z.flattenError(parsed.error).fieldErrors));
      return;
    }
    const result = await submission.run(() => callApi(`/api/expenses/${expense.id}/void`, { method: "POST", body: parsed.data }));
    if (!result) return;
    if (result.ok) {
      notify(`Expense ${expense.reference} voided.`);
      setOpen(false);
      router.refresh();
    } else if (result.code === "EXPENSE_ALREADY_VOIDED") {
      setOpen(false);
      router.refresh();
    }
  }

  return (
    <>
      <button
        type="button"
        className={button.danger}
        onClick={() => {
          submission.reset();
          setReason("");
          setOpen(true);
        }}
      >
        Void expense
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Void ${expense.reference}?`} busy={submission.pending}>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-2 text-sm text-slate-700">
            <p>
              <strong>{expense.description}</strong> ({formatMoney(expense.amount)}) will be marked as voided and excluded
              from expense totals and net profit.
            </p>
            <p>The record is kept with the reason below. A voided expense cannot be edited or restored.</p>
          </div>
          <FormError message={submission.formError} />
          <TextAreaField
            id="reason"
            label="Reason"
            required
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={submission.fieldErrors.reason}
            hint="e.g. “Entered twice” or “Wrong amount, re-recorded as EXP-000014”."
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button type="button" className={button.secondary} onClick={() => setOpen(false)} disabled={submission.pending}>
              Cancel
            </button>
            <button type="submit" className={button.danger} disabled={submission.pending}>
              {submission.pending ? "Voiding…" : "Void expense"}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
