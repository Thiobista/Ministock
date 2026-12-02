import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { card } from "@/components/ui/styles";
import { idSchema } from "@/lib/validation/common";
import { ApiError } from "@/server/http/responses";

/** Pieces shared by the purchase and sale detail pages. */

/** Loads a record by its `[id]` param; malformed or unknown ids render the 404 page. */
export async function loadByIdOr404<T>(params: Promise<{ id: string }>, load: (id: string) => Promise<T>): Promise<T> {
  const parsed = idSchema.safeParse((await params).id);
  if (!parsed.success) notFound();
  try {
    return await load(parsed.data);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export function StatCard({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "positive" | "negative" }) {
  const color = tone === "positive" ? "text-emerald-800" : tone === "negative" ? "text-red-800" : "text-slate-900";
  return (
    <div className={`${card} p-4`}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

export function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-slate-900">{children}</dd>
    </div>
  );
}
