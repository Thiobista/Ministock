import { apiRoute } from "@/server/http/api-route";
import { jsonData } from "@/server/http/responses";
import { getInventoryMetrics, getLowStockProducts, getRecentMovements } from "@/server/inventory/dashboard";

/** GET /api/dashboard/inventory: inventory metrics from live data (active products only). */
export const GET = apiRoute({ auth: "admin" }, async () => {
  const [metrics, lowStock, recentMovements] = await Promise.all([
    getInventoryMetrics(),
    getLowStockProducts(),
    getRecentMovements(),
  ]);
  return jsonData({ metrics, lowStock, recentMovements });
});
