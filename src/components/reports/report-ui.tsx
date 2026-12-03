import Link from "next/link";
import type { ReactNode } from "react";
import { z } from "zod";
import { FilterDate, FilterSelect } from "@/components/ui/filter-bar";
import { card } from "@/components/ui/styles";
import { formatAmount } from "@/lib/money";
import { REPORT_PERIOD_LABELS, REPORT_PERIODS, type ResolvedPeriod } from "@/lib/report-periods";
import { ExportCsvButton } from "./export-button";

/** Shared building blocks of the report pages (server components unless noted). */

export const REPORTS = [
  { key: "sales", href: "/reports/sales", api: "/api/reports/sales", title: "Sales", description: "Revenue, cost of goods sold and gross profit per sale." },
  { key: "purchases", href: "/reports/purchases", api: "/api/reports/purchases", title: "Purchases", description: "Stock bought, by purchase and supplier." },
  { key: "expenses", href: "/reports/expenses", api: "/api/reports/expenses", title: "Expenses", description: "Operating expenses by category and payment method." },
  { key: "profit-loss", href: "/reports/profit-loss", api: "/api/reports/profit-loss", title: "Profit & loss", description: "From revenue to net profit, with margins." },
  { key: "inventory", href: "/reports/inventory", api: "/api/reports/inventory", title: "Inventory", description: "Current stock, cost value and potential sales value." },
  { key: "stock-movements", href: "/reports/stock-movements", api: "/api/reports/stock-movements", title: "Stock movements", description: "The stock ledger: every quantity change." },
] as const;

export type ReportKey = (typeof REPORTS)[number]["key"];

export function ReportNav({ active }: { active: ReportKey }) {
  return (
    <nav aria-label="Reports" className="-mx-1 overflow-x-auto">
      <ul className="flex gap-1 px-1">
        {REPORTS.map((r) => (
          <li key={r.key}>
            <Link
              href={r.href}
              aria-current={r.key === active ? "page" : undefined}
              className={`block whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                r.key === active ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {r.title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Title, active period, notes and the export action. */
export function ReportHeader({
  report,
  range,
  rangeNote,
  exportQuery,
  children,
}: {
  report: ReportKey;
  range?: ResolvedPeriod;
  rangeNote?: string;
  exportQuery: string;
  children?: ReactNode;
}) {
  const meta = REPORTS.find((r) => r.key === report) ?? REPORTS[0];
  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/reports" className="hover:underline">
          Reports
        </Link>{" "}
        / <span className="text-slate-900">{meta.title}</span>
      </nav>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{meta.title} report</h1>
          {range && (
            <p className="mt-1 text-sm text-slate-700">
              <span className="font-medium">{range.label}</span>
              {rangeNote && <span className="text-slate-500"> · {rangeNote}</span>}
            </p>
          )}
          {children && <div className="mt-1 text-sm text-slate-600">{children}</div>}
        </div>
        <ExportCsvButton endpoint={meta.api} query={exportQuery} />
      </div>
      <ReportNav active={report} />
    </div>
  );
}

/** Period preset + custom dates. Dates are prefilled only for a custom range; entering dates makes the range custom. */
export function PeriodFields({ range }: { range: ResolvedPeriod }) {
  const custom = range.period === "custom";
  return (
    <>
      <FilterSelect
        id="filter-period"
        name="period"
        label="Period"
        defaultValue={range.period}
        options={REPORT_PERIODS.map((p) => ({ value: p, label: REPORT_PERIOD_LABELS[p] }))}
      />
      <FilterDate id="filter-from" name="from" label="From (custom)" defaultValue={custom ? (range.from ?? undefined) : undefined} />
      <FilterDate id="filter-to" name="to" label="To (custom)" defaultValue={custom ? (range.to ?? undefined) : undefined} />
    </>
  );
}

export function SummaryGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">{children}</div>;
}

export function SummaryCard({ label, value, hint, tone = "default" }: { label: string; value: string; hint?: string; tone?: "default" | "negative" }) {
  return (
    <div className={`${card} p-4 ${tone === "negative" ? "border-red-200 bg-red-50" : ""}`}>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${tone === "negative" ? "text-red-800" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

/** Horizontal share bars; widths come from exact percentages computed on the server. */
export function BreakdownBars({ title, lines, empty }: { title: string; lines: { key: string; label: string; count: number; amount: string; percent: string | null }[]; empty: string }) {
  return (
    <section className={`${card} p-5`} aria-label={title}>
      <h2 className="text-sm font-medium text-slate-500">{title}</h2>
      {lines.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {lines.map((l) => (
            <li key={l.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium text-slate-900">
                  {l.label} <span className="font-normal text-slate-500">· {l.count}</span>
                </span>
                <span className="tabular-nums text-slate-900">
                  ETB {formatAmount(l.amount)} <span className="text-slate-500">({l.percent ?? "0.0"}%)</span>
                </span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-slate-100" aria-hidden="true">
                <div className="h-2 rounded-full bg-slate-700" style={{ width: `${Math.min(100, Number(l.percent ?? 0))}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Parses page search params with a report schema. Invalid filters do not
 * break the page: defaults are used and the problems are listed.
 */
export function parseReportParams<S extends z.ZodType>(schema: S, params: Record<string, string>): { query: z.output<S>; problems: string[]; exportQuery: string } {
  const parsed = schema.safeParse(params);
  if (parsed.success) return { query: parsed.data, problems: [], exportQuery: new URLSearchParams(params).toString() };
  const problems = parsed.error.issues.map((i) => `${i.path.join(".") || "filters"}: ${i.message}`);
  return { query: schema.parse({}), problems, exportQuery: "" };
}

export function FilterProblems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;
  return (
    <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-medium">Some filters were invalid, so the default report is shown.</p>
      <ul className="mt-1 list-disc pl-5">
        {problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}

/** Current filters for pagination links (without the page number). */
export function paginationParams(params: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(params).filter(([key]) => key !== "page"));
}

/** True when any filter other than the page number is set (shows "Clear"). */
export function hasReportFilters(params: Record<string, string>): boolean {
  return Object.entries(params).some(([key, value]) => key !== "page" && value !== "");
}
