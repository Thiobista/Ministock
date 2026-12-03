import { z } from "zod";
import { isValidIsoDate } from "@/lib/dates";
import { REPORT_PERIODS } from "@/lib/report-periods";
import { idSchema, MAX_PAGE_SIZE, searchSchema } from "@/lib/validation/common";
import { EXPENSE_STATUSES, PAYMENT_METHODS } from "@/lib/validation/expenses";
import { MOVEMENT_TYPES, STOCK_FILTERS } from "@/lib/validation/inventory";

/**
 * Report query parameters. Unlike the history lists (which silently fall back
 * to defaults), report filters are validated strictly: an invalid value is a
 * 422 from the API, so an export never silently covers a different range than
 * the one requested. Empty strings (unset <select>/<input> in GET forms) mean
 * "not set".
 */

const blankToUndefined = (value: unknown) => (value === "" ? undefined : value);
function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(blankToUndefined, schema.optional());
}

const reportDate = z.string().trim().refine(isValidIsoDate, "Use a valid date (YYYY-MM-DD).");

export const REPORT_PAGE_SIZE = 25;

const shared = {
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(100_000).default(1)),
  pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(REPORT_PAGE_SIZE)),
  /** json (default) or csv: the CSV export contains every matching row, not just one page. */
  format: z.preprocess(blankToUndefined, z.enum(["json", "csv"]).default("json")),
};

const periodShape = {
  period: optional(z.enum(REPORT_PERIODS)),
  from: optional(reportDate),
  to: optional(reportDate),
};

function withPeriodRules<T extends { period?: string; from?: string; to?: string }>(value: T, ctx: z.RefinementCtx) {
  if (value.from && value.to && value.from > value.to) {
    ctx.addIssue({ code: "custom", path: ["to"], message: "The end date must be on or after the start date." });
  }
  if (value.period === "custom" && !value.from && !value.to) {
    ctx.addIssue({ code: "custom", path: ["from"], message: "Choose a start and/or end date for a custom range." });
  }
}

export const SALES_REPORT_SORTS = ["newest", "oldest", "revenue_desc", "profit_desc"] as const;
export const salesReportQuerySchema = z
  .object({
    ...periodShape,
    q: searchSchema,
    productId: optional(idSchema),
    sort: z.preprocess(blankToUndefined, z.enum(SALES_REPORT_SORTS).default("newest")),
    ...shared,
  })
  .superRefine(withPeriodRules);

export const PURCHASE_REPORT_SORTS = ["newest", "oldest", "amount_desc", "quantity_desc"] as const;
export const purchaseReportQuerySchema = z
  .object({
    ...periodShape,
    q: searchSchema,
    supplierId: optional(idSchema),
    sort: z.preprocess(blankToUndefined, z.enum(PURCHASE_REPORT_SORTS).default("newest")),
    ...shared,
  })
  .superRefine(withPeriodRules);

export const EXPENSE_REPORT_SORTS = ["newest", "oldest", "amount_desc", "amount_asc"] as const;
export const expenseReportQuerySchema = z
  .object({
    ...periodShape,
    q: searchSchema,
    categoryId: optional(idSchema),
    paymentMethod: optional(z.enum(PAYMENT_METHODS)),
    /** Which rows to list; totals always exclude voided expenses. */
    status: z.preprocess(blankToUndefined, z.enum(EXPENSE_STATUSES).default("recorded")),
    sort: z.preprocess(blankToUndefined, z.enum(EXPENSE_REPORT_SORTS).default("newest")),
    ...shared,
  })
  .superRefine(withPeriodRules);

export const profitLossQuerySchema = z
  .object({ ...periodShape, format: shared.format })
  .superRefine(withPeriodRules);

export const INVENTORY_REPORT_SORTS = ["name", "sku", "quantity", "cost_value_desc", "sales_value_desc"] as const;
export const inventoryReportQuerySchema = z.object({
  q: searchSchema,
  categoryId: optional(idSchema),
  stock: z.preprocess(blankToUndefined, z.enum(STOCK_FILTERS).default("all")),
  /** Which products to list; summary totals always cover active products only. */
  status: z.preprocess(blankToUndefined, z.enum(["active", "archived", "all"]).default("active")),
  sort: z.preprocess(blankToUndefined, z.enum(INVENTORY_REPORT_SORTS).default("name")),
  ...shared,
});

export const MOVEMENT_REPORT_SORTS = ["newest", "oldest"] as const;
export const stockMovementReportQuerySchema = z
  .object({
    ...periodShape,
    /** Product name or SKU. */
    q: searchSchema,
    productId: optional(idSchema),
    type: optional(z.enum(MOVEMENT_TYPES)),
    sort: z.preprocess(blankToUndefined, z.enum(MOVEMENT_REPORT_SORTS).default("newest")),
    ...shared,
  })
  .superRefine(withPeriodRules);

export type SalesReportQuery = z.output<typeof salesReportQuerySchema>;
export type PurchaseReportQuery = z.output<typeof purchaseReportQuerySchema>;
export type ExpenseReportQuery = z.output<typeof expenseReportQuerySchema>;
export type ProfitLossQuery = z.output<typeof profitLossQuerySchema>;
export type InventoryReportQuery = z.output<typeof inventoryReportQuerySchema>;
export type StockMovementReportQuery = z.output<typeof stockMovementReportQuerySchema>;
