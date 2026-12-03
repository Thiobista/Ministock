import { inventoryReportQuerySchema } from "@/lib/validation/reports";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/query";
import { csvResponse, jsonData } from "@/server/http/responses";
import { getInventoryReport, exportInventoryReport } from "@/server/reports/inventory";

/**
 * GET /api/reports/inventory?q=&categoryId=&stock=all|in|low|out&status=active|archived|all&sort=&page=&pageSize=&format=
 * Read-only. format=csv downloads every matching row (same filters) as CSV.
 * Invalid filters are rejected with 422.
 */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  const query = readQuery(request, inventoryReportQuerySchema);
  if (query.format === "csv") {
    const { filename, csv } = await exportInventoryReport(query);
    return csvResponse(filename, csv);
  }
  return jsonData(await getInventoryReport(query));
});
