"use client";

import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { useToast } from "@/components/ui/toast";
import { callApi } from "@/lib/api-client";

interface StatusToggleProps {
  /** e.g. "/api/products/abc/status" */
  endpoint: string;
  isActive: boolean;
  entityLabel: string;
  name: string;
  /** Extra explanation shown when archiving. */
  archiveNote?: string;
  triggerClassName?: string;
}

/** Archive/deactivate or reactivate a record, with confirmation. */
export function StatusToggle({ endpoint, isActive, entityLabel, name, archiveNote, triggerClassName }: StatusToggleProps) {
  const router = useRouter();
  const notify = useToast();
  const verb = isActive ? "Archive" : "Reactivate";

  return (
    <ConfirmButton
      label={verb}
      triggerClassName={triggerClassName}
      title={`${verb} ${entityLabel.toLowerCase()}?`}
      tone={isActive ? "danger" : "primary"}
      confirmLabel={verb}
      description={
        isActive ? (
          <>
            <p>
              <strong>{name}</strong> will be hidden from active lists and can no longer be edited until it is reactivated.
              Nothing is deleted.
            </p>
            {archiveNote && <p className="mt-2">{archiveNote}</p>}
          </>
        ) : (
          <p>
            <strong>{name}</strong> will become active again.
          </p>
        )
      }
      onConfirm={async () => {
        const result = await callApi(endpoint, { method: "PUT", body: { isActive: !isActive } });
        if (!result.ok && result.status === 401) {
          router.replace("/login");
          return true;
        }
        if (!result.ok) {
          notify(result.message, "error");
          return true;
        }
        notify(`${entityLabel} ${isActive ? "archived" : "reactivated"}.`);
        router.refresh();
        return true;
      }}
    />
  );
}
