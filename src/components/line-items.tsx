"use client";

import { useCallback, useRef, useState } from "react";
import { button } from "@/components/ui/styles";

/**
 * Shared pieces of the purchase and sale forms: editable item rows with stable
 * keys, and mapping of validation issues to "items.N.field" error keys (the
 * same keys the server uses for business-rule errors such as INSUFFICIENT_STOCK).
 */

export interface RowBase {
  key: number;
  productId: string;
  quantity: string;
}

export function useLineRows<Row extends RowBase>(blank: () => Omit<Row, "key">) {
  const nextKey = useRef(1);
  const make = useCallback(() => ({ ...blank(), key: nextKey.current++ }) as Row, [blank]);
  // The first row uses key 0; later rows take keys from the ref (1, 2, …) in event handlers.
  const [rows, setRows] = useState<Row[]>(() => [{ ...blank(), key: 0 } as Row]);

  const update = useCallback((key: number, patch: Partial<Row>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }, []);
  const add = useCallback(() => setRows((current) => [...current, make()]), [make]);
  const remove = useCallback((key: number) => {
    setRows((current) => (current.length > 1 ? current.filter((row) => row.key !== key) : current));
  }, []);

  return { rows, update, add, remove };
}

/** Zod issues → { "items.0.quantity": "message", "purchaseDate": "message", … } (first message wins). */
export function issuesToFieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join(".") || "form";
    errors[key] ??= issue.message;
  }
  return errors;
}

export function RemoveLineButton({ onClick, disabled, line }: { onClick: () => void; disabled: boolean; line: number }) {
  return (
    <button type="button" className={button.small} onClick={onClick} disabled={disabled} aria-label={`Remove line ${line}`}>
      Remove
    </button>
  );
}

export function LineError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-xs text-red-700">
      {message}
    </p>
  );
}
