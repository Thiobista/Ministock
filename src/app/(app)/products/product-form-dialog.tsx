"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { z } from "zod";
import { Dialog } from "@/components/ui/dialog";
import { FormError, SelectField, TextAreaField, TextField } from "@/components/ui/form-fields";
import { button } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { firstErrors, useSubmission } from "@/components/ui/use-submission";
import { callApi } from "@/lib/api-client";
import { CURRENCY } from "@/lib/money";
import { productCreateSchema, productUpdateSchema } from "@/lib/validation/inventory";

export interface ProductFormValues {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  categoryId: string;
  costPrice: string;
  sellingPrice: string;
  minStockLevel: number;
}

interface ProductFormDialogProps {
  categories: { id: string; name: string }[];
  /** Present when editing. */
  product?: ProductFormValues;
  triggerClassName?: string;
}

const BASE_FIELDS = ["name", "sku", "description", "categoryId", "costPrice", "sellingPrice", "minStockLevel"] as const;

export function ProductFormDialog({ categories, product, triggerClassName }: ProductFormDialogProps) {
  const router = useRouter();
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const submission = useSubmission();
  const editing = Boolean(product);
  const errors = submission.fieldErrors;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values: Record<string, string> = Object.fromEntries(BASE_FIELDS.map((f) => [f, String(form.get(f) ?? "")]));
    if (!editing) values.openingQuantity = String(form.get("openingQuantity") ?? "");

    const parsed = (editing ? productUpdateSchema : productCreateSchema).safeParse(values);
    if (!parsed.success) {
      submission.setFieldErrors(firstErrors(z.flattenError(parsed.error).fieldErrors));
      submission.setFormError("Please correct the highlighted fields.");
      return;
    }
    const result = await submission.run(() =>
      product
        ? callApi(`/api/products/${product.id}`, { method: "PATCH", body: values })
        : callApi<{ id: string }>("/api/products", { method: "POST", body: values }),
    );
    if (result?.ok) {
      notify(editing ? "Product updated." : "Product created with its opening stock recorded.");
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
        disabled={!editing && categories.length === 0}
        title={!editing && categories.length === 0 ? "Create an active category first." : undefined}
      >
        {editing ? "Edit" : "New product"}
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "Edit product" : "New product"}
        description={editing ? "Quantity is changed with a stock adjustment, not here." : undefined}
        busy={submission.pending}
        size="lg"
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormError message={submission.formError} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="name" label="Product name" required maxLength={120} defaultValue={product?.name} error={errors.name} autoFocus />
            <TextField
              id="sku"
              label="SKU / product code"
              required
              maxLength={40}
              defaultValue={product?.sku}
              error={errors.sku}
              hint="Saved in uppercase; must be unique."
              autoCapitalize="characters"
              spellCheck={false}
            />
          </div>
          <SelectField
            id="categoryId"
            label="Category"
            required
            defaultValue={product?.categoryId ?? ""}
            placeholder="Select a category"
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            error={errors.categoryId}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="costPrice"
              label={`Cost price (${CURRENCY})`}
              required
              inputMode="decimal"
              defaultValue={product?.costPrice}
              placeholder="0.00"
              error={errors.costPrice}
            />
            <TextField
              id="sellingPrice"
              label={`Selling price (${CURRENCY})`}
              required
              inputMode="decimal"
              defaultValue={product?.sellingPrice}
              placeholder="0.00"
              error={errors.sellingPrice}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {!editing && (
              <TextField
                id="openingQuantity"
                label="Opening quantity"
                required
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                defaultValue="0"
                error={errors.openingQuantity}
                hint="The stock you have on hand now. It is recorded as the opening entry in this product's stock history."
              />
            )}
            <TextField
              id="minStockLevel"
              label="Minimum stock level"
              required
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              defaultValue={product?.minStockLevel ?? 0}
              error={errors.minStockLevel}
              hint="The product is flagged as low stock at or below this quantity."
            />
          </div>
          <TextAreaField id="description" label="Description" maxLength={1000} rows={2} defaultValue={product?.description ?? ""} error={errors.description} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={button.secondary} onClick={() => setOpen(false)} disabled={submission.pending}>
              Cancel
            </button>
            <button type="submit" className={button.primary} disabled={submission.pending}>
              {submission.pending ? "Saving…" : editing ? "Save changes" : "Create product"}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
