import { stockMovementReportQuerySchema } from "@/lib/validation/reports";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/query";
import { csvResponse, jsonData } from "@/server/http/responses";
import { getStockMovementReport, exportStockMovementReport } from "@/server/reports/stock-movements";

/**
 * GET /api/reports/stock-movements?period=today|yesterday|this_week|this_month|last_month|all|custom&from=&to=&q=<name or SKU>&productId=&type=&sort=newest|oldest&page=&pageSize=&format=
 * Read-only. format=csv downloads every matching row (same filters) as CSV.
 * Invalid filters are rejected with 422.
 */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  const query = readQuery(request, stockMovementReportQuerySchema);
  if (query.format === "csv") {
    const { filename, csv } = await exportStockMovementReport(query);
    return csvResponse(filename, csv);
  }
  return jsonData(await getStockMovementReport(query));
});
