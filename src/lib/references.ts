/**
 * Purchases, sales and expenses are numbered by the database (autoincrement); the
 * human reference is derived from the number: PUR-000042, SAL-000107, EXP-000003.
 */
export const PURCHASE_PREFIX = "PUR";
export const SALE_PREFIX = "SAL";
export const EXPENSE_PREFIX = "EXP";

export function formatReference(prefix: string, number: number): string {
  return `${prefix}-${String(number).padStart(6, "0")}`;
}

/**
 * Parses a search term into a reference number for the given prefix:
 * "PUR-000042", "pur-42", "PUR42", "000042" and "42" → 42.
 * Returns null when the term cannot be a reference of this kind.
 */
export function parseReferenceNumber(prefix: string, term: string): number | null {
  const match = new RegExp(String.raw`^(?:${prefix}\s*-?\s*)?0*(\d{1,9})$`, "i").exec(term.trim());
  if (!match?.[1]) return null;
  const number = Number(match[1]);
  return number > 0 ? number : null;
}
