"use client";

import { type ReactNode, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { button } from "@/components/ui/styles";

interface ConfirmButtonProps {
  label: ReactNode;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "primary";
  triggerClassName?: string;
  disabled?: boolean;
  disabledReason?: string;
  /** Return true on success (closes the dialog). */
  onConfirm: () => Promise<boolean>;
}

/** A button that asks for confirmation in a dialog before running an action. */
export function ConfirmButton({
  label,
  title,
  description,
  confirmLabel,
  tone = "primary",
  triggerClassName = button.small,
  disabled,
  disabledReason,
  onConfirm,
}: ConfirmButtonProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    const ok = await onConfirm();
    setBusy(false);
    if (ok) setOpen(false);
  }

  return (
    <>
      <button type="button" className={triggerClassName} disabled={disabled} title={disabled ? disabledReason : undefined} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title} busy={busy}>
        <div className="text-sm text-slate-700">{description}</div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={button.secondary} onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={tone === "danger" ? button.danger : button.primary} onClick={confirm} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </Dialog>
    </>
  );
}
