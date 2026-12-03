import { type PaymentMethod, Prisma } from "@/generated/prisma/client";
import { n, renderCsv, t } from "@/lib/csv";
import { formatBusinessTimestamp } from "@/lib/dates";
import { periodSlug, type ResolvedPeriod } from "@/lib/report-periods";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/validation/expenses";
import type { ExpenseReportQuery } from "@/lib/validation/reports";
import { EXPENSE_ORDER_BY, type ExpenseDto, expenseListWhere, expenseSelect, toExpenseDto } from "@/server/expenses/expenses";
import {
  averageOf,
  percentOf,
  periodOf,
  readSnapshot,
  type ReportOptions,
  type ReportRows,
  rowsPage,
  rowWindow,
} from "@/server/reports/shared";

/**
 * Expense report. Totals and breakdowns count only VALID (not voided)
 * expenses, using the same filter builder as the expense history, and they
 * match the dashboard's operating expenses for the same period. The status
 * filter only chooses which rows are listed, so voided expenses can be
 * inspected without ever entering a total. Records and revisions are only read.
 */

export interface BreakdownLine {
  key: string;
  label: string;
  count: number;
  amount: string;
  /** Share of the valid total, e.g. "62.5"; null when the total is zero. */
  percent: string | null;
}

export interface ExpenseReportSummary {
  expenseCount: number;
  totalAmount: string;
  averageAmount: string;
  /** Voided expenses matching the other filters (shown for information, never in totals). */
  voidedCount: number;
  voidedAmount: string;
  byCategory: BreakdownLine[];
  byPaymentMethod: BreakdownLine[];
}

export interface ExpenseReport {
  range: ResolvedPeriod;
  summary: ExpenseReportSummary;
  rows: ReportRows<ExpenseDto>;
}

const money = (value: Prisma.Decimal | null | undefined) => (value ? value.toFixed(2) : "0.00");

export async function getExpenseReport(query: ExpenseReportQuery, options: ReportOptions = {}): Promise<ExpenseReport> {
  const mode = options.mode ?? "page";
  const range = periodOf(query, options.now);
  const filters = {
    q: query.q,
    categoryId: query.categoryId,
    paymentMethod: query.paymentMethod as PaymentMethod | undefined,
    from: range.from ?? undefined,
    to: range.to ?? undefined,
  };
  const valid = expenseListWhere({ ...filters, status: "recorded" });
  const voided = expenseListWhere({ ...filters, status: "voided" });
  const listed = expenseListWhere({ ...filters, status: query.status });

  return readSnapshot(async (tx) => {
    const [totals, voidedTotals, byCategory, byMethod, categories, listedCount] = await Promise.all([
      tx.expense.aggregate({ where: valid, _sum: { amount: true }, _count: { _all: true } }),
      tx.expense.aggregate({ where: voided, _sum: { amount: true }, _count: { _all: true } }),
      tx.expense.groupBy({ by: ["categoryId"], where: valid, _sum: { amount: true }, _count: { _all: true } }),
      tx.expense.groupBy({ by: ["paymentMethod"], where: valid, _sum: { amount: true }, _count: { _all: true } }),
      tx.expenseCategory.findMany({ select: { id: true, name: true } }),
      tx.expense.count({ where: listed }),
    ]);
    const window = rowWindow(mode, query.page, query.pageSize, listedCount);
    const rows = await tx.expense.findMany({
      where: listed,
      select: expenseSelect,
      orderBy: EXPENSE_ORDER_BY[query.sort],
      take: window.take,
      skip: window.skip,
    });

    const totalAmount = money(totals._sum.amount);
    const names = new Map(categories.map((c) => [c.id, c.name]));
    const line = (key: string, label: string, count: number, amount: Prisma.Decimal | null): BreakdownLine => ({
      key,
      label,
      count,
      amount: money(amount),
      percent: percentOf(money(amount), totalAmount),
    });

    return {
      range,
      summary: {
        expenseCount: totals._count._all,
        totalAmount,
        averageAmount: averageOf(totalAmount, totals._count._all),
        voidedCount: voidedTotals._count._all,
        voidedAmount: money(voidedTotals._sum.amount),
        byCategory: byCategory
          .map((g) => line(g.categoryId, names.get(g.categoryId) ?? "Unknown", g._count._all, g._sum.amount))
          .sort((a, b) => new Prisma.Decimal(b.amount).cmp(a.amount) || a.label.localeCompare(b.label)),
        byPaymentMethod: PAYMENT_METHODS.flatMap((method) => {
          const g = byMethod.find((m) => m.paymentMethod === method);
          return g ? [line(method, PAYMENT_METHOD_LABELS[method], g._count._all, g._sum.amount)] : [];
        }),
      },
      rows: rowsPage(rows.map(toExpenseDto), listedCount, query, mode),
    };
  });
}

export async function exportExpenseReport(query: ExpenseReportQuery, options: ReportOptions = {}): Promise<{ filename: string; csv: string }> {
  const report = await getExpenseReport(query, { ...options, mode: "export" });
  const s = report.summary;
  const breakdownRows = (lines: BreakdownLine[]) => lines.map((l) => [t(l.label), n(l.count), n(l.amount), n(l.percent)]);
  const csv = renderCsv({
    title: "MiniStock expense report",
    meta: [
      ["Period", report.range.label],
      [
        "Filters",
        [
          query.q ? `search "${query.q}"` : null,
          query.categoryId ? "one category" : null,
          query.paymentMethod ? `payment method ${PAYMENT_METHOD_LABELS[query.paymentMethod]}` : null,
          `rows: ${query.status === "recorded" ? "valid expenses" : query.status === "voided" ? "voided expenses" : "all expenses"}`,
        ]
          .filter(Boolean)
          .join("; "),
      ],
      ["Generated (Addis Ababa)", formatBusinessTimestamp(options.now ?? new Date())],
      ["Currency", "ETB"],
      ["Note", "Totals and breakdowns exclude voided expenses."],
    ],
    summary: [
      ["Valid expenses (count)", n(s.expenseCount)],
      ["Total valid expenses", n(s.totalAmount)],
      ["Average expense", n(s.averageAmount)],
      ["Voided expenses (count, excluded)", n(s.voidedCount)],
      ["Voided amount (excluded)", n(s.voidedAmount)],
    ],
    sections: [
      { title: "By category", headers: ["Category", "Count", "Amount (ETB)", "Share (%)"], rows: breakdownRows(s.byCategory) },
      { title: "By payment method", headers: ["Payment method", "Count", "Amount (ETB)", "Share (%)"], rows: breakdownRows(s.byPaymentMethod) },
    ],
    table: {
      headers: ["Reference", "Expense date", "Description", "Category", "Payment method", "Amount (ETB)", "Status", "Void reason"],
      rows: report.rows.items.map((e) => [
        t(e.reference),
        t(e.expenseDate),
        t(e.description),
        t(e.categoryName),
        t(PAYMENT_METHOD_LABELS[e.paymentMethod]),
        n(e.amount),
        t(e.status === "VOIDED" ? "Voided" : "Recorded"),
        t(e.voidReason ?? ""),
      ]),
    },
  });
  return { filename: `expense-report_${periodSlug(report.range)}.csv`, csv };
}
