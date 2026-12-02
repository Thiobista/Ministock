"use client";

import { useRouter } from "next/navigation";
import { StatusToggle } from "@/components/status-toggle";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { useToast } from "@/components/ui/toast";
import { callApi } from "@/lib/api-client";
import { CategoryFormDialog } from "./category-form-dialog";

interface CategoryRowActionsProps {
  category: { id: string; name: string; description: string | null; isActive: boolean; productCount: number };
}

export function CategoryRowActions({ category }: CategoryRowActionsProps) {
  const router = useRouter();
  const notify = useToast();
  const inUse = category.productCount > 0;

  return (
    <div className="flex flex-wrap justify-end gap-2">
      {category.isActive && <CategoryFormDialog category={category} />}
      <StatusToggle
        endpoint={`/api/categories/${category.id}/status`}
        isActive={category.isActive}
        entityLabel="Category"
        name={category.name}
        archiveNote="A category can only be archived when none of its products are active."
      />
      <ConfirmButton
        label="Delete"
        title="Delete category?"
        tone="danger"
        confirmLabel="Delete permanently"
        disabled={inUse}
        disabledReason="Categories linked to products cannot be deleted. Archive it instead."
        description={
          <p>
            <strong>{category.name}</strong> has never been used by a product and will be permanently deleted.
          </p>
        }
        onConfirm={async () => {
          const result = await callApi(`/api/categories/${category.id}`, { method: "DELETE" });
          if (!result.ok && result.status === 401) {
            router.replace("/login");
            return true;
          }
          if (!result.ok) {
            notify(result.message, "error");
            return true;
          }
          notify("Category deleted.");
          router.refresh();
          return true;
        }}
      />
    </div>
  );
}
