import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { businessToday } from "@/lib/dates";
import { requireAdmin } from "@/server/auth/current-admin";
import { listActiveProductOptions } from "@/server/inventory/products";
import { SaleForm } from "./sale-form";

export const metadata: Metadata = { title: "New sale" };

export default async function NewSalePage() {
  await requireAdmin();
  const products = await listActiveProductOptions();
  const sellable = products.some((p) => p.quantity > 0);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/sales" className="hover:underline">
          Sales
        </Link>{" "}
        / <span className="text-slate-900">New sale</span>
      </nav>
      <PageHeader title="New sale" description="Record products sold. Quantities are removed from stock at the current selling price." />
      {!sellable ? (
        <EmptyState title="Nothing in stock to sell">
          <Link href="/purchases/new" className="underline">
            Record a purchase
          </Link>{" "}
          or add products with stock first.
        </EmptyState>
      ) : (
        <SaleForm
          products={products.map(({ id, name, sku, quantity, sellingPrice }) => ({ id, name, sku, quantity, sellingPrice }))}
          today={businessToday()}
        />
      )}
    </div>
  );
}
