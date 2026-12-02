import type { Metadata } from "next";
import { formatBusinessDateTime } from "@/lib/dates";
import { requireAdmin } from "@/server/auth/current-admin";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Dashboard" };

/**
 * Authenticated home. Shows only data that exists at this stage (account,
 * session and stored settings); inventory and financial metrics are added
 * with their modules.
 */
export default async function DashboardPage() {
  const admin = await requireAdmin();
  const settings = await getSettings();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{settings?.businessName ?? "MiniStock"}</h1>
        <p className="mt-1 text-sm text-slate-600">Signed in as {admin.email}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-5" aria-labelledby="session-heading">
          <h2 id="session-heading" className="text-sm font-medium text-slate-500">
            Session
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">Expires</dt>
              <dd className="font-medium">{formatBusinessDateTime(admin.sessionExpiresAt)} (Addis Ababa)</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5" aria-labelledby="report-heading">
          <h2 id="report-heading" className="text-sm font-medium text-slate-500">
            Daily WhatsApp report
          </h2>
          {settings ? (
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">Status</dt>
                <dd className="font-medium">{settings.reportEnabled ? "Enabled" : "Disabled"}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">Send time</dt>
                <dd className="font-medium">{settings.reportTime} (Addis Ababa)</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">Recipient override</dt>
                <dd className="font-medium">{settings.recipientNumber ? "Configured" : "Not set"}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-3 text-sm text-amber-700" role="status">
              Settings have not been initialized. Run <code className="font-mono">pnpm db:seed</code>.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
