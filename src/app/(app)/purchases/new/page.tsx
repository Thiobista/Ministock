import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { businessToday } from "@/lib/dates";
import { requireAdmin } from "@/server/auth/current-admin";
import { listActiveProductOptions } from "@/server/inventory/products";
import { listActiveSupplierOptions } from "@/server/inventory/suppliers";
import { PurchaseForm } from "./purchase-form";

export const metadata: Metadata = { title: "New purchase" };

export default async function NewPurchasePage() {
  await requireAdmin();
  const [suppliers, products] = await Promise.all([listActiveSupplierOptions(), listActiveProductOptions()]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-600">
        <Link href="/purchases" className="hover:underline">
          Purchases
        </Link>{" "}
        / <span className="text-slate-900">New purchase</span>
      </nav>
      <PageHeader
        title="New purchase"
        description="Record stock received. Quantities are added to stock and each product's cost price becomes the unit cost paid."
      />
      {products.length === 0 ? (
        <EmptyState title="No active products">
          <Link href="/products" className="underline">
            Add a product
          </Link>{" "}
          before recording a purchase.
        </EmptyState>
      ) : (
        <PurchaseForm suppliers={suppliers} products={products} today={businessToday()} />
      )}
    </div>
  );
}
