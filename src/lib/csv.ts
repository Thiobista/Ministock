/**
 * Minimal RFC 4180 CSV writer for report exports.
 *
 * - Text cells: a value starting with = + - @ TAB or CR is prefixed with an
 *   apostrophe so spreadsheets show it as text instead of running it as a
 *   formula (CSV/formula injection). Commas, quotes and line breaks are quoted.
 * - Number cells: only plain decimal strings ("-2.50", "1200") are written as
 *   numbers; anything else is treated as text. Negative amounts therefore stay
 *   numeric while "-cmd" in a description is neutralized.
 * - Output: UTF-8 BOM (so Excel reads Amharic text correctly) and CRLF line ends.
 */

export type CsvCell = { text: string | null | undefined } | { number: string | number | null | undefined };

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

export function escapeCsvText(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function formatCsvCell(cell: CsvCell): string {
  if ("number" in cell) {
    if (cell.number === null || cell.number === undefined) return "";
    const value = String(cell.number);
    return PLAIN_NUMBER.test(value) ? value : escapeCsvText(value);
  }
  return cell.text === null || cell.text === undefined ? "" : escapeCsvText(cell.text);
}

export const t = (text: string | null | undefined): CsvCell => ({ text });
export const n = (number: string | number | null | undefined): CsvCell => ({ number });

export interface CsvDocument {
  title: string;
  /** Lines such as ["Period", "This month · …"]. */
  meta: [string, string][];
  /** Summary metrics: label + value (numbers stay numeric). */
  summary: [string, CsvCell][];
  /** Further labelled sections (e.g. breakdowns), each with its own header row. */
  sections?: { title: string; headers: string[]; rows: CsvCell[][] }[];
  /** The detail table. */
  table: { headers: string[]; rows: CsvCell[][] };
}

/** Renders a report: title, meta, summary, optional sections, then the detail table, separated by blank lines. */
export function renderCsv(doc: CsvDocument): string {
  const lines: string[] = [];
  const row = (cells: CsvCell[]) => lines.push(cells.map(formatCsvCell).join(","));
  row([t(doc.title)]);
  for (const [label, value] of doc.meta) row([t(label), t(value)]);
  lines.push("");
  row([t("Summary"), t("Value")]);
  for (const [label, value] of doc.summary) row([t(label), value]);
  for (const section of doc.sections ?? []) {
    lines.push("");
    row([t(section.title)]);
    row(section.headers.map(t));
    for (const cells of section.rows) row(cells);
  }
  lines.push("");
  row(doc.table.headers.map(t));
  for (const cells of doc.table.rows) row(cells);
  return `﻿${lines.join("\r\n")}\r\n`;
}
