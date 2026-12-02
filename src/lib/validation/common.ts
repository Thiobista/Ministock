import { z } from "zod";

/**
 * Reusable Zod building blocks shared by client forms and API routes.
 * The server always re-validates; these schemas are the single source of rules.
 */

/** Trim and collapse inner whitespace runs (incl. tabs/newlines) to one space. */
export function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/** Required single-line text, whitespace-normalized. */
export function requiredName(label: string, max: number) {
  return z
    .string({ error: `${label} is required.` })
    .transform(collapseWhitespace)
    .pipe(
      z
        .string()
        .min(1, `${label} is required.`)
        .max(max, `${label} must be at most ${max} characters.`),
    );
}

/**
 * Optional text. Output:
 *   undefined → field not provided (unchanged on update)
 *   null      → explicitly cleared ("" or whitespace or null)
 *   string    → trimmed value (single-line fields also collapse whitespace)
 */
export function optionalText(label: string, max: number, options: { multiline?: boolean } = {}) {
  return z
    .union([z.string(), z.null()], { error: `${label} must be text.` })
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      const cleaned = options.multiline ? value.replace(/\r\n?/g, "\n").trim() : collapseWhitespace(value);
      return cleaned === "" ? null : cleaned;
    })
    .refine((value) => value == null || value.length <= max, `${label} must be at most ${max} characters.`);
}

/** Up to 10 integer digits and 2 decimals: fits PostgreSQL Decimal(12,2). */
export const MONEY_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

/**
 * Money as an exact decimal STRING ("12.50"). Numbers are accepted only if
 * their decimal representation already satisfies the pattern, so binary
 * floating-point artefacts (0.30000000000000004) are rejected, never rounded.
 */
export function moneySchema(label: string) {
  return z
    .union([z.string(), z.number()], { error: `${label} is required.` })
    .transform((value) => (typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : value.trim()))
    .pipe(
      z
        .string()
        .min(1, `${label} is required.`)
        .regex(MONEY_PATTERN, `${label} must be a non-negative amount with at most 2 decimal places.`),
    )
    .transform(normalizeMoneyString);
}

/** "5" → "5.00", "5.5" → "5.50", "007.10" → "7.10". String-only, no floats. */
export function normalizeMoneyString(value: string): string {
  const [rawInt = "0", rawFrac = ""] = value.split(".");
  const int = rawInt.replace(/^0+(?=\d)/, "");
  return `${int}.${rawFrac.padEnd(2, "0")}`;
}

export const MAX_QUANTITY = 1_000_000_000;

/** Whole number in [min, MAX_QUANTITY]. Accepts digit strings from forms. */
export function wholeNumber(label: string, options: { min?: number; max?: number } = {}) {
  const min = options.min ?? 0;
  const max = options.max ?? MAX_QUANTITY;
  return z.preprocess(
    (value) => (typeof value === "string" && /^\s*-?\d+\s*$/.test(value) ? Number(value) : value),
    z
      .number({ error: `${label} must be a whole number.` })
      .int(`${label} must be a whole number.`)
      .min(min, min === 0 ? `${label} cannot be negative.` : `${label} must be at least ${min}.`)
      .max(max, `${label} must be at most ${max.toLocaleString("en-US")}.`),
  );
}

/** Prisma cuid ids. Anything else cannot exist, so callers can answer 404/422. */
export const idSchema = z.string().regex(/^[a-z0-9]{20,40}$/, "Invalid id.");

export const searchSchema = z
  .string()
  .optional()
  .transform((value) => (value ? collapseWhitespace(value).slice(0, 100) : undefined))
  .transform((value) => (value === "" ? undefined : value));

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export const paginationShape = {
  page: z.coerce.number().int().min(1).max(100_000).catch(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).catch(DEFAULT_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
};

export const recordStatusSchema = z.enum(["active", "archived", "all"]).catch("active").default("active");

export const statusChangeSchema = z.strictObject({
  isActive: z.boolean({ error: "isActive must be true or false." }),
});
