import { profitLossQuerySchema } from "@/lib/validation/reports";
import { apiRoute } from "@/server/http/api-route";
import { readQuery } from "@/server/http/query";
import { csvResponse, jsonData } from "@/server/http/responses";
import { getProfitLossReport, exportProfitLossReport } from "@/server/reports/profit-loss";

/**
 * GET /api/reports/profit-loss?period=today|yesterday|this_week|this_month|last_month|all|custom&from=&to=&format=
 * Read-only. format=csv downloads every matching row (same filters) as CSV.
 * Invalid filters are rejected with 422.
 */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  const query = readQuery(request, profitLossQuerySchema);
  if (query.format === "csv") {
    const { filename, csv } = await exportProfitLossReport(query);
    return csvResponse(filename, csv);
  }
  return jsonData(await getProfitLossReport(query));
});
