import { purchaseReportQuerySchema } from "@/lib/validation/reports";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/query";
import { csvResponse, jsonData } from "@/server/http/responses";
import { getPurchaseReport, exportPurchaseReport } from "@/server/reports/purchases";

/**
 * GET /api/reports/purchases?period=today|yesterday|this_week|this_month|last_month|all|custom&from=&to=&q=<PUR ref>&supplierId=&sort=newest|oldest|amount_desc|quantity_desc&page=&pageSize=&format=
 * Read-only. format=csv downloads every matching row (same filters) as CSV.
 * Invalid filters are rejected with 422.
 */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  const query = readQuery(request, purchaseReportQuerySchema);
  if (query.format === "csv") {
    const { filename, csv } = await exportPurchaseReport(query);
    return csvResponse(filename, csv);
  }
  return jsonData(await getPurchaseReport(query));
});
