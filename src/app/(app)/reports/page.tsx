import type { Metadata } from "next";
import Link from "next/link";
import { REPORTS } from "@/components/reports/report-ui";
import { PageHeader } from "@/components/ui/display";
import { card } from "@/components/ui/styles";
import { requireAdmin } from "@/server/auth/current-admin";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  await requireAdmin();
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Reports"
        description="Business reports built from the recorded sales, purchases, expenses and stock ledger. Every report can be filtered and exported as CSV."
      />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((r) => (
          <li key={r.key}>
            <Link
              href={r.href}
              className={`${card} block h-full p-5 hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900`}
            >
              <h2 className="font-semibold text-slate-900">{r.title}</h2>
              <p className="mt-1 text-sm text-slate-600">{r.description}</p>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">
        Dates are business dates in Addis Ababa. Periods: today, yesterday, this week (from Monday), this month, last month,
        all time or a custom range.
      </p>
    </div>
  );
}
