import Link from "next/link";
import type { ReactNode } from "react";
import { button, input } from "@/components/ui/styles";

/**
 * Search/filter form submitted with GET, so filters live in the URL
 * (shareable, back-button friendly) and work without client JavaScript.
 */
export function FilterBar({ action, children, hasFilters }: { action: string; children: ReactNode; hasFilters: boolean }) {
  return (
    <form method="get" action={action} role="search" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      {children}
      <div className="flex gap-2">
        <button type="submit" className={button.secondary}>
          Apply
        </button>
        {hasFilters && (
          <Link href={action} className={button.secondary}>
            Clear
          </Link>
        )}
      </div>
    </form>
  );
}

export function FilterSearch({ defaultValue, placeholder, label = "Search" }: { defaultValue?: string; placeholder: string; label?: string }) {
  return (
    <div className="sm:w-64">
      <label htmlFor="filter-q" className="block text-xs font-medium text-slate-600">
        {label}
      </label>
      <input id="filter-q" name="q" type="search" defaultValue={defaultValue} placeholder={placeholder} maxLength={100} className={input} />
    </div>
  );
}

export function FilterSelect({
  id,
  name,
  label,
  defaultValue,
  options,
}: {
  id: string;
  name: string;
  label: string;
  defaultValue?: string;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="sm:w-48">
      <label htmlFor={id} className="block text-xs font-medium text-slate-600">
        {label}
      </label>
      <select id={id} name={name} defaultValue={defaultValue} className={input}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FilterDate({ id, name, label, defaultValue }: { id: string; name: string; label: string; defaultValue?: string }) {
  return (
    <div className="sm:w-44">
      <label htmlFor={id} className="block text-xs font-medium text-slate-600">
        {label}
      </label>
      <input id={id} name={name} type="date" defaultValue={defaultValue} className={input} />
    </div>
  );
}

export const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];
