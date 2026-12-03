import { salesReportQuerySchema } from "@/lib/validation/reports";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/query";
import { csvResponse, jsonData } from "@/server/http/responses";
import { getSalesReport, exportSalesReport } from "@/server/reports/sales";

/**
 * GET /api/reports/sales?period=today|yesterday|this_week|this_month|last_month|all|custom&from=&to=&q=<SAL ref>&productId=&sort=newest|oldest|revenue_desc|profit_desc&page=&pageSize=&format=json|csv
 * Read-only. format=csv downloads every matching row (same filters) as CSV.
 * Invalid filters are rejected with 422.
 */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  const query = readQuery(request, salesReportQuerySchema);
  if (query.format === "csv") {
    const { filename, csv } = await exportSalesReport(query);
    return csvResponse(filename, csv);
  }
  return jsonData(await getSalesReport(query));
});
