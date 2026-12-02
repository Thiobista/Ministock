"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { issuesToFieldErrors } from "@/components/line-items";
import { FormError, SelectField, TextAreaField, TextField } from "@/components/ui/form-fields";
import { button, card } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { useSubmission } from "@/components/ui/use-submission";
import { callApi } from "@/lib/api-client";
import { CURRENCY, formatMoney } from "@/lib/money";
import { expenseCreateSchema, expenseUpdateSchema, PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/validation/expenses";

interface ExpenseFormProps {
  /** All categories; archived ones are offered only when editing an expense that already uses them. */
  categories: { id: string; name: string; isActive: boolean }[];
  /** Current business date (Addis Ababa), "YYYY-MM-DD". */
  today: string;
  /** Present when editing. */
  expense?: {
    id: string;
    reference: string;
    categoryId: string;
    amount: string;
    description: string;
    expenseDate: string;
    paymentMethod: string;
  };
}

/**
 * Create or edit an expense. Validation here is for usability; the server
 * validates again and decides. New expenses carry an idempotency key, so a
 * retried submission (double click, flaky network) is recorded only once.
 */
export function ExpenseForm({ categories, today, expense }: ExpenseFormProps) {
  const router = useRouter();
  const notify = useToast();
  const submission = useSubmission();
  const editing = Boolean(expense);
  const [values, setValues] = useState({
    categoryId: expense?.categoryId ?? "",
    amount: expense?.amount ?? "",
    description: expense?.description ?? "",
    expenseDate: expense?.expenseDate ?? today,
    paymentMethod: expense?.paymentMethod ?? "CASH",
  });
  // Kept across retries of the same values; cleared whenever a value changes.
  const requestId = useRef<string | null>(null);
  const errors = submission.fieldErrors;

  const categoryOptions = categories
    .filter((c) => c.isActive || c.id === expense?.categoryId)
    .map((c) => ({ value: c.id, label: c.isActive ? c.name : `${c.name} (archived)` }));

  function set<K extends keyof typeof values>(key: K, value: (typeof values)[K]) {
    requestId.current = null;
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submission.pending) return;
    requestId.current ??= crypto.randomUUID();
    const body = editing ? values : { ...values, clientRequestId: requestId.current };
    const parsed = (editing ? expenseUpdateSchema : expenseCreateSchema).safeParse(body);
    if (!parsed.success) {
      submission.setFieldErrors(issuesToFieldErrors(parsed.error.issues));
      submission.setFormError("Please correct the highlighted fields.");
      return;
    }
    submission.setFieldErrors({});

    type Saved = { id: string; reference: string; amount: string };
    const result = await submission.run(() =>
      expense
        ? callApi<Saved>(`/api/expenses/${expense.id}`, { method: "PATCH", body })
        : callApi<{ expense: Saved; replayed: boolean }>("/api/expenses", { method: "POST", body }).then((r) =>
            r.ok ? { ...r, data: { ...r.data.expense, replayed: r.data.replayed } } : r,
          ),
    );
    if (!result) return;
    if (!result.ok) {
      // Business-rule errors (archived category, voided expense) carry a specific message.
      if (result.status !== 401 && result.code !== "VALIDATION_FAILED") submission.setFormError(result.message);
      return;
    }
    const saved = result.data as Saved & { replayed?: boolean };
    if (editing) notify(`Expense ${saved.reference} updated.`);
    else if (saved.replayed) notify(`${saved.reference} was already recorded.`);
    else notify(`Expense ${saved.reference} recorded (${formatMoney(saved.amount)}).`);
    router.push(`/expenses/${saved.id}`);
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <FormError message={submission.formError} />
      <div className={`${card} grid gap-4 p-5 sm:grid-cols-2`}>
        <SelectField
          id="categoryId"
          label="Category"
          required
          value={values.categoryId}
          onChange={(e) => set("categoryId", e.target.value)}
          placeholder="Select a category"
          options={categoryOptions}
          error={errors.categoryId}
          autoFocus={!editing}
        />
        <TextField
          id="amount"
          label={`Amount (${CURRENCY})`}
          required
          inputMode="decimal"
          placeholder="0.00"
          value={values.amount}
          onChange={(e) => set("amount", e.target.value)}
          error={errors.amount}
          hint="Greater than zero, at most 2 decimal places."
        />
        <TextField
          id="expenseDate"
          label="Expense date"
          type="date"
          required
          max={today}
          value={values.expenseDate}
          onChange={(e) => set("expenseDate", e.target.value)}
          error={errors.expenseDate}
        />
        <SelectField
          id="paymentMethod"
          label="Payment method"
          required
          value={values.paymentMethod}
          onChange={(e) => set("paymentMethod", e.target.value)}
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))}
          error={errors.paymentMethod}
        />
        <div className="sm:col-span-2">
          <TextAreaField
            id="description"
            label="Description"
            required
            rows={3}
            maxLength={500}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            error={errors.description}
            hint="What was paid for, e.g. “December shop rent” or “Generator repair”."
          />
        </div>
      </div>
      {editing && (
        <p className="text-xs text-slate-500">The previous values are kept in the expense&apos;s change history.</p>
      )}
      <div className="flex justify-end gap-2">
        <Link href={expense ? `/expenses/${expense.id}` : "/expenses"} className={button.secondary}>
          Cancel
        </Link>
        <button type="submit" className={button.primary} disabled={submission.pending || categoryOptions.length === 0}>
          {submission.pending ? "Saving…" : editing ? "Save changes" : "Record expense"}
        </button>
      </div>
    </form>
  );
}
