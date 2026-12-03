"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { button } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";

/**
 * Downloads the report as CSV with the filters currently applied. The file is
 * fetched with the session cookie (same authenticated endpoint as the JSON
 * report), then saved through a temporary object URL.
 */
export function ExportCsvButton({ endpoint, query }: { endpoint: string; query: string }) {
  const router = useRouter();
  const notify = useToast();
  const [pending, setPending] = useState(false);

  async function download() {
    if (pending) return;
    setPending(true);
    try {
      const params = new URLSearchParams(query);
      params.delete("page");
      params.set("format", "csv");
      const response = await fetch(`${endpoint}?${params.toString()}`, { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        notify(body?.error?.message ?? "The export could not be created. Please try again.", "error");
        return;
      }
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "report.csv";
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      notify(`Downloaded ${filename}.`);
    } catch {
      notify("Could not reach the server. Check your connection.", "error");
    } finally {
      setPending(false);
    }
  }

  return (
    <button type="button" className={button.secondary} onClick={download} disabled={pending} aria-busy={pending}>
      {pending ? "Preparing CSV…" : "Export CSV"}
    </button>
  );
}
