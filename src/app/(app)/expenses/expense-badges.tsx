import { PAYMENT_METHOD_LABELS, type PaymentMethodValue } from "@/lib/validation/expenses";

const badgeBase = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

export function ExpenseStatusBadge({ status }: { status: "RECORDED" | "VOIDED" }) {
  return status === "VOIDED" ? (
    <span className={`${badgeBase} bg-red-50 text-red-800 ring-red-200`}>Voided</span>
  ) : (
    <span className={`${badgeBase} bg-emerald-50 text-emerald-800 ring-emerald-200`}>Recorded</span>
  );
}

export function paymentMethodLabel(method: string): string {
  return PAYMENT_METHOD_LABELS[method as PaymentMethodValue] ?? method;
}
