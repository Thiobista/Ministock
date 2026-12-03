import { describe, expect, it } from "vitest";
import { escapeCsvText, formatCsvCell, n, renderCsv, t } from "@/lib/csv";
import { addDaysIso, businessDayStart, formatBusinessTimestamp, isoWeekday } from "@/lib/dates";
import { periodSlug, resolvePeriod } from "@/lib/report-periods";
import {
  expenseReportQuerySchema,
  inventoryReportQuerySchema,
  profitLossQuerySchema,
  salesReportQuerySchema,
  stockMovementReportQuerySchema,
} from "@/lib/validation/reports";
import { marginOf } from "@/server/reports/profit-loss";
import { averageOf, containsPattern, percentOf } from "@/server/reports/shared";

describe("CSV writing", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(escapeCsvText("plain")).toBe("plain");
    expect(escapeCsvText("a,b")).toBe('"a,b"');
    expect(escapeCsvText('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvText("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvText("crlf\r\nx")).toBe('"crlf\r\nx"');
    expect(escapeCsvText(" padded ")).toBe('" padded "');
  });

  it.each(["=SUM(A1:A9)", "+1+1", "-2+3", "@cmd", "\tTAB", "\rCR", '=HYPERLINK("http://x","y")'])(
    "neutralizes formula injection in text %j",
    (value) => {
      const cell = escapeCsvText(value);
      const unquoted = cell.startsWith('"') ? cell.slice(1) : cell;
      expect(unquoted.startsWith("'")).toBe(true);
    },
  );

  it("keeps real numbers numeric (including negatives) but treats anything else as text", () => {
    expect(formatCsvCell(n("-2.50"))).toBe("-2.50");
    expect(formatCsvCell(n("1234567.89"))).toBe("1234567.89");
    expect(formatCsvCell(n(42))).toBe("42");
    expect(formatCsvCell(n("-1+1"))).toBe("'-1+1");
    expect(formatCsvCell(n(null))).toBe("");
    expect(formatCsvCell(t(undefined))).toBe("");
  });

  it("renders a document with BOM, CRLF, summary, sections and table", () => {
    const csv = renderCsv({
      title: "Report",
      meta: [["Period", "Today · 01 Jan 2026"]],
      summary: [["Revenue", n("300.00")]],
      sections: [{ title: "By category", headers: ["Category", "Amount"], rows: [[t("Rent"), n("10.00")]] }],
      table: { headers: ["Reference", "Note"], rows: [[t("SAL-000001"), t("=1+1, ok")]] },
    });
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv.slice(1).split("\r\n")).toEqual([
      "Report",
      "Period,Today · 01 Jan 2026",
      "",
      "Summary,Value",
      "Revenue,300.00",
      "",
      "By category",
      "Category,Amount",
      "Rent,10.00",
      "",
      "Reference,Note",
      `SAL-000001,"'=1+1, ok"`,
      "",
    ]);
  });
});

describe("report periods (Africa/Addis_Ababa business dates)", () => {
  // Wednesday 2026-12-02, 10:00 in Addis Ababa.
  const now = new Date("2026-12-02T07:00:00Z");

  it.each([
    ["today", "2026-12-02", "2026-12-02"],
    ["yesterday", "2026-12-01", "2026-12-01"],
    ["this_week", "2026-11-30", "2026-12-02"],
    ["this_month", "2026-12-01", "2026-12-02"],
    ["last_month", "2026-11-01", "2026-11-30"],
  ] as const)("%s → %s … %s", (period, from, to) => {
    expect(resolvePeriod({ period }, now)).toMatchObject({ period, from, to });
  });

  it("defaults to this month; all time is unbounded; explicit dates win", () => {
    expect(resolvePeriod({}, now)).toMatchObject({ period: "this_month", from: "2026-12-01" });
    expect(resolvePeriod({ period: "all" }, now)).toMatchObject({ from: null, to: null, label: "All time · all dates" });
    expect(resolvePeriod({ period: "today", from: "2026-01-01", to: "2026-01-31" }, now)).toMatchObject({
      period: "custom",
      from: "2026-01-01",
      to: "2026-01-31",
      label: "Custom range · 01 Jan 2026 – 31 Jan 2026",
    });
  });

  it("uses the Addis Ababa date, not UTC, around midnight", () => {
    // 2026-02-28 21:30 UTC = 1 March 00:30 in Addis Ababa
    expect(resolvePeriod({ period: "today" }, new Date("2026-02-28T21:30:00Z"))).toMatchObject({ from: "2026-03-01" });
    expect(resolvePeriod({ period: "yesterday" }, new Date("2026-02-28T21:30:00Z"))).toMatchObject({ from: "2026-02-28" });
    expect(resolvePeriod({ period: "last_month" }, new Date("2026-03-01T00:30:00Z"))).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(resolvePeriod({ period: "last_month" }, new Date("2026-01-15T09:00:00Z"))).toMatchObject({ from: "2025-12-01", to: "2025-12-31" });
  });

  it("week starts on Monday (Sunday belongs to the previous week)", () => {
    expect(resolvePeriod({ period: "this_week" }, new Date("2026-12-06T09:00:00Z"))).toMatchObject({ from: "2026-11-30", to: "2026-12-06" });
    expect(resolvePeriod({ period: "this_week" }, new Date("2026-12-07T09:00:00Z"))).toMatchObject({ from: "2026-12-07", to: "2026-12-07" });
  });

  it("date helpers", () => {
    expect(addDaysIso("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysIso("2026-01-01", -1)).toBe("2025-12-31");
    expect(isoWeekday("2026-12-06")).toBe(7);
    expect(businessDayStart("2026-03-01").toISOString()).toBe("2026-02-28T21:00:00.000Z");
    expect(formatBusinessTimestamp(new Date("2026-02-28T21:05:00Z"))).toBe("2026-03-01 00:05");
    expect(periodSlug({ from: "2026-12-01", to: "2026-12-31" })).toBe("2026-12-01_2026-12-31");
    expect(periodSlug({ from: null, to: null })).toBe("all-time");
  });
});

describe("report query validation (strict)", () => {
  it("accepts empty form values as unset and applies defaults", () => {
    expect(salesReportQuerySchema.parse({ period: "", from: "", productId: "", sort: "", page: "", format: "" })).toMatchObject({
      period: undefined,
      from: undefined,
      sort: "newest",
      page: 1,
      pageSize: 25,
      format: "json",
    });
  });

  it.each([
    [salesReportQuerySchema, { period: "decade" }],
    [salesReportQuerySchema, { from: "2026-02-30" }],
    [salesReportQuerySchema, { from: "2026-12-31", to: "2026-01-01" }],
    [salesReportQuerySchema, { period: "custom" }],
    [salesReportQuerySchema, { sort: "random" }],
    [salesReportQuerySchema, { page: "0" }],
    [salesReportQuerySchema, { pageSize: "1000" }],
    [salesReportQuerySchema, { productId: "x' OR 1=1" }],
    [salesReportQuerySchema, { format: "xlsx" }],
    [expenseReportQuerySchema, { paymentMethod: "CHEQUE" }],
    [expenseReportQuerySchema, { status: "deleted" }],
    [inventoryReportQuerySchema, { stock: "plenty" }],
    [stockMovementReportQuerySchema, { type: "THEFT" }],
    [profitLossQuerySchema, { to: "yesterday" }],
  ])("rejects invalid filter %#", (schema, params) => {
    expect(schema.safeParse(params).success).toBe(false);
  });
});

describe("exact report arithmetic", () => {
  it("margins: Decimal division, null when revenue is zero", () => {
    expect(marginOf("80.00", "300.00")).toBe("26.67");
    expect(marginOf("-2.50", "7.50")).toBe("-33.33");
    expect(marginOf("0.00", "0.00")).toBeNull();
    expect(marginOf("-50.00", "0.00")).toBeNull();
  });

  it("averages and shares", () => {
    expect(averageOf("100.00", 3)).toBe("33.33");
    expect(averageOf("0.30", 2)).toBe("0.15");
    expect(averageOf("0.00", 0)).toBe("0.00");
    expect(percentOf("1", "3")).toBe("33.3");
    expect(percentOf("5", "0.00")).toBeNull();
  });

  it("escapes LIKE wildcards in searches", () => {
    expect(containsPattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});
