"use client";

import { button } from "@/components/ui/styles";

/** Shown when a page fails to load (e.g. the database is unreachable). No internal details are displayed. */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-lg rounded-lg border border-red-200 bg-red-50 p-6">
      <h1 className="text-lg font-semibold text-red-900">This page could not be loaded</h1>
      <p className="mt-1 text-sm text-red-800">
        Something went wrong while loading data. Check that the database is reachable, then try again.
      </p>
      <button type="button" onClick={reset} className={`${button.secondary} mt-4`}>
        Try again
      </button>
    </div>
  );
}
