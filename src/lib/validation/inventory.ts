import { z } from "zod";
import {
  MAX_QUANTITY,
  idSchema,
  moneySchema,
  optionalText,
  paginationShape,
  recordStatusSchema,
  requiredName,
  searchSchema,
  wholeNumber,
} from "@/lib/validation/common";

// ─── Categories ────────────────────────────────────────────────────────────

const categoryFields = {
  name: requiredName("Name", 60),
  description: optionalText("Description", 500, { multiline: true }),
};

export const categoryCreateSchema = z.strictObject(categoryFields);
export const categoryUpdateSchema = z
  .strictObject({ name: categoryFields.name.optional(), description: categoryFields.description })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Provide at least one field to update.");

export const categoryListQuerySchema = z.object({
  q: searchSchema,
  status: recordStatusSchema,
  ...paginationShape,
});

// ─── Suppliers ─────────────────────────────────────────────────────────────

/** Optional phone: digits with optional leading +, spaces, dashes, parentheses; 7–15 digits. */
const phoneSchema = optionalText("Phone", 30).refine((value) => {
  if (value == null) return true;
  const digits = value.replace(/\D/g, "").length;
  return /^\+?[0-9 ()-]+$/.test(value) && digits >= 7 && digits <= 15;
}, "Enter a valid phone number (7–15 digits; +, spaces, dashes and parentheses allowed).");

const optionalEmailSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => (value == null ? value : value.trim().toLowerCase() || null))
  .pipe(z.email("Enter a valid email address.").max(254, "Email is too long.").nullable().optional());

const supplierFields = {
  name: requiredName("Name", 120),
  contactPerson: optionalText("Contact person", 120),
  phone: phoneSchema,
  email: optionalEmailSchema,
  address: optionalText("Address", 500, { multiline: true }),
  notes: optionalText("Notes", 1000, { multiline: true }),
};

export const supplierCreateSchema = z.strictObject(supplierFields);
export const supplierUpdateSchema = z
  .strictObject({ ...supplierFields, name: supplierFields.name.optional() })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Provide at least one field to update.");

export const supplierListQuerySchema = categoryListQuerySchema;

// ─── Products ──────────────────────────────────────────────────────────────

export const SKU_PATTERN = /^[A-Z0-9][A-Z0-9._/-]*$/;

/** SKUs are trimmed and uppercased, so "abc-1" and "ABC-1" are the same SKU. */
export const skuSchema = z
  .string({ error: "SKU is required." })
  .transform((value) => value.trim().toUpperCase())
  .pipe(
    z
      .string()
      .min(1, "SKU is required.")
      .max(40, "SKU must be at most 40 characters.")
      .regex(SKU_PATTERN, "SKU may contain letters, digits, '.', '_', '/' and '-', starting with a letter or digit."),
  );

const productFields = {
  name: requiredName("Name", 120),
  sku: skuSchema,
  description: optionalText("Description", 1000, { multiline: true }),
  categoryId: idSchema.or(z.literal("")).refine((v) => v !== "", "Select a category."),
  costPrice: moneySchema("Cost price"),
  sellingPrice: moneySchema("Selling price"),
  minStockLevel: wholeNumber("Minimum stock"),
};

const QUANTITY_KEYS = ["quantity", "openingQuantity", "quantityChange"];

/** Quantity is never part of a product update: it changes only through stock movements. */
const rejectQuantityKeys = {
  error: (issue: { code?: string; keys?: string[] }) =>
    issue.code === "unrecognized_keys" && issue.keys?.some((key) => QUANTITY_KEYS.includes(key))
      ? "Quantity cannot be edited directly. Use a stock adjustment, which is recorded in the stock history."
      : undefined,
};

export const productCreateSchema = z.strictObject({
  ...productFields,
  /** Initial stock balance, recorded as the product's OPENING stock movement. */
  openingQuantity: wholeNumber("Opening quantity"),
});

export const productUpdateSchema = z
  .strictObject(
    {
      name: productFields.name.optional(),
      sku: productFields.sku.optional(),
      description: productFields.description,
      categoryId: productFields.categoryId.optional(),
      costPrice: productFields.costPrice.optional(),
      sellingPrice: productFields.sellingPrice.optional(),
      minStockLevel: productFields.minStockLevel.optional(),
    },
    rejectQuantityKeys,
  )
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Provide at least one field to update.");

export const STOCK_FILTERS = ["all", "in", "low", "out"] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];
export const PRODUCT_SORTS = ["name", "sku", "quantity", "updated"] as const;

export const productListQuerySchema = z.object({
  q: searchSchema,
  categoryId: idSchema.optional().catch(undefined),
  stock: z.enum(STOCK_FILTERS).catch("all").default("all"),
  status: recordStatusSchema,
  sort: z.enum(PRODUCT_SORTS).catch("name").default("name"),
  ...paginationShape,
});

// ─── Stock ─────────────────────────────────────────────────────────────────

export const stockAdjustmentSchema = z.strictObject({
  quantityChange: wholeNumber("Quantity change", { min: -MAX_QUANTITY }).refine(
    (value) => value !== 0,
    "Quantity change cannot be zero.",
  ),
  reason: z
    .string({ error: "A reason is required." })
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .min(3, "Describe the reason (at least 3 characters).")
        .max(500, "Reason must be at most 500 characters."),
    ),
  /** Idempotency key generated by the client; a retried submission is applied once. */
  clientRequestId: z.uuid("Invalid request id.").optional(),
});

export const MOVEMENT_TYPES = ["OPENING", "ADJUSTMENT", "PURCHASE", "SALE"] as const;

export const movementListQuerySchema = z.object({
  productId: idSchema.optional().catch(undefined),
  type: z.enum(MOVEMENT_TYPES).optional().catch(undefined),
  ...paginationShape,
});

export type CategoryCreateInput = z.output<typeof categoryCreateSchema>;
export type CategoryUpdateInput = z.output<typeof categoryUpdateSchema>;
export type SupplierCreateInput = z.output<typeof supplierCreateSchema>;
export type SupplierUpdateInput = z.output<typeof supplierUpdateSchema>;
export type ProductCreateInput = z.output<typeof productCreateSchema>;
export type ProductUpdateInput = z.output<typeof productUpdateSchema>;
export type ProductListQuery = z.output<typeof productListQuerySchema>;
export type StockAdjustmentInput = z.output<typeof stockAdjustmentSchema>;
