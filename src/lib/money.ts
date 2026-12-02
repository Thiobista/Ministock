/**
 * Display helpers for money values that arrive as exact decimal strings
 * (e.g. "1234.50" from Prisma.Decimal#toFixed). Pure string manipulation:
 * no conversion to JavaScript numbers, so no floating-point rounding.
 */
export const CURRENCY = "ETB";

/** "1234567.5" → "1,234,567.50"; "-12" → "-12.00". */
export function formatAmount(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return value;
  const [, sign = "", int = "0", frac = ""] = match;
  const grouped = int.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${grouped}.${frac.padEnd(2, "0").slice(0, 2)}`;
}

/** "ETB 1,234.50" */
export function formatMoney(value: string): string {
  return `${CURRENCY} ${formatAmount(value)}`;
}

export function formatQuantity(value: number): string {
  return value.toLocaleString("en-US");
}

// ─── Exact arithmetic for previews in the browser ────────────────────────────
// Integer cents as BigInt: exact for any amount. The server recalculates every
// figure with Prisma.Decimal; these helpers only drive form previews.

const MONEY_TEXT = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;
const ZERO = BigInt(0);
const HUNDRED = BigInt(100);

/** "12.5" → 1250n; null if the text is not a plain decimal with ≤ 2 places. */
export function toCents(value: string): bigint | null {
  const match = MONEY_TEXT.exec(value.trim());
  if (!match) return null;
  const [, sign = "", int = "0", frac = ""] = match;
  const cents = BigInt(int) * HUNDRED + BigInt(frac.padEnd(2, "0") || "0");
  return sign === "-" ? -cents : cents;
}

/** 1250n → "12.50". */
export function fromCents(cents: bigint): string {
  const negative = cents < ZERO;
  const abs = negative ? -cents : cents;
  return `${negative ? "-" : ""}${abs / HUNDRED}.${(abs % HUNDRED).toString().padStart(2, "0")}`;
}

/** unit × quantity, or null if either is not valid. */
export function multiplyMoney(unit: string, quantity: number): string | null {
  const cents = toCents(unit);
  if (cents === null || !Number.isSafeInteger(quantity)) return null;
  return fromCents(cents * BigInt(quantity));
}

export function sumMoney(values: string[]): string {
  return fromCents(values.reduce((sum, value) => sum + (toCents(value) ?? ZERO), ZERO));
}

export function subtractMoney(a: string, b: string): string {
  return fromCents((toCents(a) ?? ZERO) - (toCents(b) ?? ZERO));
}
