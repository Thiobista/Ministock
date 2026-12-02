import Link from "next/link";
import type { ReactNode } from "react";
import { button, card } from "@/components/ui/styles";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={`${card} px-6 py-10 text-center`}>
      <p className="font-medium text-slate-900">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-600">{children}</div>}
    </div>
  );
}

const badgeBase = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

export function ActiveBadge({ isActive, inactiveLabel = "Archived" }: { isActive: boolean; inactiveLabel?: string }) {
  return isActive ? (
    <span className={`${badgeBase} bg-emerald-50 text-emerald-800 ring-emerald-200`}>Active</span>
  ) : (
    <span className={`${badgeBase} bg-slate-100 text-slate-700 ring-slate-300`}>{inactiveLabel}</span>
  );
}

export function StockBadge({ status }: { status: "in" | "low" | "out" }) {
  if (status === "out") return <span className={`${badgeBase} bg-red-50 text-red-800 ring-red-200`}>Out of stock</span>;
  if (status === "low") return <span className={`${badgeBase} bg-amber-50 text-amber-900 ring-amber-300`}>Low stock</span>;
  return <span className={`${badgeBase} bg-emerald-50 text-emerald-800 ring-emerald-200`}>In stock</span>;
}

const MOVEMENT_LABELS = { OPENING: "Opening balance", ADJUSTMENT: "Adjustment", PURCHASE: "Purchase", SALE: "Sale" } as const;

export function MovementTypeBadge({ type }: { type: keyof typeof MOVEMENT_LABELS }) {
  return <span className={`${badgeBase} bg-slate-50 text-slate-700 ring-slate-300`}>{MOVEMENT_LABELS[type]}</span>;
}

export function SignedQuantity({ value }: { value: number }) {
  if (value > 0) return <span className="font-medium text-emerald-700">+{value.toLocaleString("en-US")}</span>;
  if (value < 0) return <span className="font-medium text-red-700">−{Math.abs(value).toLocaleString("en-US")}</span>;
  return <span className="text-slate-500">0</span>;
}

/** Page links that keep the current filters. Rendered on the server. */
export function Pagination({
  basePath,
  params,
  page,
  totalPages,
  total,
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  page: number;
  totalPages: number;
  total: number;
}) {
  if (totalPages <= 1) return <p className="text-sm text-slate-600">{total.toLocaleString("en-US")} result{total === 1 ? "" : "s"}</p>;
  const href = (target: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    query.set("page", String(target));
    return `${basePath}?${query.toString()}`;
  };
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 text-sm text-slate-600">
      <span>
        Page {page} of {totalPages} · {total.toLocaleString("en-US")} results
      </span>
      <span className="flex gap-2">
        {page > 1 ? (
          <Link href={href(page - 1)} className={button.small} rel="prev">
            Previous
          </Link>
        ) : (
          <span className={`${button.small} opacity-50`} aria-disabled="true">
            Previous
          </span>
        )}
        {page < totalPages ? (
          <Link href={href(page + 1)} className={button.small} rel="next">
            Next
          </Link>
        ) : (
          <span className={`${button.small} opacity-50`} aria-disabled="true">
            Next
          </span>
        )}
      </span>
    </nav>
  );
}
