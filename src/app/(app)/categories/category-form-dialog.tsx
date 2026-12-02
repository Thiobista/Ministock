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
import { categoryCreateSchema } from "@/lib/validation/inventory";

interface CategoryFormDialogProps {
  category?: { id: string; name: string; description: string | null };
  triggerClassName?: string;
}

/** Create (no `category`) or edit a category. */
export function CategoryFormDialog({ category, triggerClassName }: CategoryFormDialogProps) {
  const router = useRouter();
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const submission = useSubmission();
  const editing = Boolean(category);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = { name: String(form.get("name") ?? ""), description: String(form.get("description") ?? "") };

    const parsed = categoryCreateSchema.safeParse(values);
    if (!parsed.success) {
      submission.setFieldErrors(firstErrors(z.flattenError(parsed.error).fieldErrors));
      return;
    }
    const result = await submission.run(() =>
      category
        ? callApi(`/api/categories/${category.id}`, { method: "PATCH", body: values })
        : callApi("/api/categories", { method: "POST", body: values }),
    );
    if (result?.ok) {
      notify(editing ? "Category updated." : "Category created.");
      setOpen(false);
      router.refresh();
    }
  }

  return (
    <>
      <button
        type="button"
        className={triggerClassName ?? (editing ? button.small : button.primary)}
        onClick={() => {
          submission.reset();
          setOpen(true);
        }}
      >
        {editing ? "Edit" : "New category"}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={editing ? "Edit category" : "New category"} busy={submission.pending}>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormError message={submission.formError} />
          <TextField id="name" label="Name" required maxLength={60} defaultValue={category?.name} error={submission.fieldErrors.name} autoFocus />
          <TextAreaField
            id="description"
            label="Description"
            maxLength={500}
            defaultValue={category?.description ?? ""}
            error={submission.fieldErrors.description}
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={button.secondary} onClick={() => setOpen(false)} disabled={submission.pending}>
              Cancel
            </button>
            <button type="submit" className={button.primary} disabled={submission.pending}>
              {submission.pending ? "Saving…" : editing ? "Save changes" : "Create category"}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
