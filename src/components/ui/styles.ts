/** Shared Tailwind class strings, matching the existing login/dashboard styling. */

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900";
const base = `inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-medium ${focus} disabled:cursor-not-allowed disabled:opacity-60`;

export const button = {
  primary: `${base} bg-slate-900 px-4 py-2 text-white hover:bg-slate-800`,
  secondary: `${base} border border-slate-300 bg-white px-4 py-2 text-slate-700 hover:bg-slate-50`,
  danger: `${base} bg-red-700 px-4 py-2 text-white hover:bg-red-800`,
  small: `${base} border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50`,
  link: `rounded text-sm font-medium text-slate-900 underline-offset-2 hover:underline ${focus}`,
};

export const input =
  "mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/20 aria-invalid:border-red-600 disabled:bg-slate-100";

export const card = "rounded-lg border border-slate-200 bg-white";

export const table = {
  wrapper: "overflow-x-auto rounded-lg border border-slate-200 bg-white",
  table: "min-w-full divide-y divide-slate-200 text-sm",
  th: "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500",
  thRight: "px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500",
  td: "px-4 py-3 align-middle text-slate-700",
  tdRight: "px-4 py-3 text-right align-middle tabular-nums text-slate-700",
};
