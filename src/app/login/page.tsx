import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentAdmin } from "@/server/auth/current-admin";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">MiniStock</h1>
          <p className="mt-1 text-sm text-slate-600">Sign in to manage stock and finances.</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <Suspense fallback={null}>
            <RedirectIfSignedIn />
          </Suspense>
          <LoginForm />
        </div>
      </div>
    </main>
  );
}

/** Already signed in (valid database session) → go to the dashboard. */
async function RedirectIfSignedIn() {
  const admin = await getCurrentAdmin();
  if (admin) redirect("/");
  return null;
}
