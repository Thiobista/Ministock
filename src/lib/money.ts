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
