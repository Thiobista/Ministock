import { expenseReportQuerySchema } from "@/lib/validation/reports";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/query";
import { csvResponse, jsonData } from "@/server/http/responses";
import { getExpenseReport, exportExpenseReport } from "@/server/reports/expenses";

/**
 * GET /api/reports/expenses?period=today|yesterday|this_week|this_month|last_month|all|custom&from=&to=&q=&categoryId=&paymentMethod=&status=recorded|voided|all&sort=&page=&pageSize=&format=
 * Read-only. format=csv downloads every matching row (same filters) as CSV.
 * Invalid filters are rejected with 422.
 */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  const query = readQuery(request, expenseReportQuerySchema);
  if (query.format === "csv") {
    const { filename, csv } = await exportExpenseReport(query);
    return csvResponse(filename, csv);
  }
  return jsonData(await getExpenseReport(query));
});
