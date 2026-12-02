"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { z } from "zod";
import { Dialog } from "@/components/ui/dialog";
import { FormError, TextAreaField, TextField } from "@/components/ui/form-fields";
import { button } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { firstErrors, useSubmission } from "@/components/ui/use-submission";
import { callApi } from "@/lib/api-client";
import { supplierCreateSchema } from "@/lib/validation/inventory";

export interface SupplierFormValues {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
}

const FIELDS = ["name", "contactPerson", "phone", "email", "address", "notes"] as const;

export function SupplierFormDialog({ supplier }: { supplier?: SupplierFormValues }) {
  const router = useRouter();
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const submission = useSubmission();
  const editing = Boolean(supplier);
  const errors = submission.fieldErrors;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(FIELDS.map((field) => [field, String(form.get(field) ?? "")]));

    const parsed = supplierCreateSchema.safeParse(values);
    if (!parsed.success) {
      submission.setFieldErrors(firstErrors(z.flattenError(parsed.error).fieldErrors));
      return;
    }
    const result = await submission.run(() =>
      supplier
        ? callApi(`/api/suppliers/${supplier.id}`, { method: "PATCH", body: values })
        : callApi("/api/suppliers", { method: "POST", body: values }),
    );
    if (result?.ok) {
      notify(editing ? "Supplier updated." : "Supplier created.");
      setOpen(false);
      router.refresh();
    }
  }

  return (
    <>
      <button
        type="button"
        className={editing ? button.small : button.primary}
        onClick={() => {
          submission.reset();
          setOpen(true);
        }}
      >
        {editing ? "Edit" : "New supplier"}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={editing ? "Edit supplier" : "New supplier"} busy={submission.pending} size="lg">
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormError message={submission.formError} />
          <TextField id="name" label="Supplier name" required maxLength={120} defaultValue={supplier?.name} error={errors.name} autoFocus />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="contactPerson" label="Contact person" maxLength={120} defaultValue={supplier?.contactPerson ?? ""} error={errors.contactPerson} />
            <TextField
              id="phone"
              label="Phone"
              type="tel"
              inputMode="tel"
              maxLength={30}
              defaultValue={supplier?.phone ?? ""}
              error={errors.phone}
              hint="e.g. +251 911 234 567"
            />
          </div>
          <TextField id="email" label="Email" type="email" inputMode="email" maxLength={254} defaultValue={supplier?.email ?? ""} error={errors.email} />
          <TextAreaField id="address" label="Address" maxLength={500} rows={2} defaultValue={supplier?.address ?? ""} error={errors.address} />
          <TextAreaField id="notes" label="Notes" maxLength={1000} rows={2} defaultValue={supplier?.notes ?? ""} error={errors.notes} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={button.secondary} onClick={() => setOpen(false)} disabled={submission.pending}>
              Cancel
            </button>
            <button type="submit" className={button.primary} disabled={submission.pending}>
              {submission.pending ? "Saving…" : editing ? "Save changes" : "Create supplier"}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
