import Link from "next/link";
import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";
import { NavLinks } from "@/components/nav-links";
import { ToastProvider } from "@/components/ui/toast";
import { requireAdmin } from "@/server/auth/current-admin";

/**
 * Layout for every authenticated page. The session is validated against the
 * database here (requireAdmin redirects to /login otherwise). Pages must still
 * call requireAdmin() themselves before loading data, because layouts are not
 * re-rendered on every client-side navigation.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}

async function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();

  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-slate-200 bg-white md:w-56 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-4 py-4 md:block">
          <Link href="/" className="text-lg font-semibold tracking-tight text-slate-900">
            MiniStock
          </Link>
        </div>
        <nav aria-label="Main" className="px-2 pb-3 md:pb-0">
          <NavLinks />
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-end gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <span className="truncate text-sm text-slate-600" title={admin.email}>
            {admin.email}
          </span>
          <LogoutButton />
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6">
          <ToastProvider>{children}</ToastProvider>
        </main>
      </div>
    </div>
  );
}

function ShellFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-live="polite">
      <span className="text-sm text-slate-500">Loading…</span>
    </div>
  );
}
