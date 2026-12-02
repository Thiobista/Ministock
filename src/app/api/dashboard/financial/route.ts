import { apiRoute } from "@/server/http/api-route";
import { jsonData } from "@/server/http/responses";
import { getFinancialMetrics, getRecentPurchases, getRecentSales } from "@/server/transactions/financials";

/**
 * GET /api/dashboard/financial: revenue, COGS, gross profit, sales count and
 * purchase totals (today in Addis Ababa and all time), plus recent sales and purchases.
 */
export const GET = apiRoute({ auth: "admin" }, async () => {
  const [metrics, recentSales, recentPurchases] = await Promise.all([
    getFinancialMetrics(),
    getRecentSales(),
    getRecentPurchases(),
  ]);
  return jsonData({ metrics, recentSales, recentPurchases });
});
