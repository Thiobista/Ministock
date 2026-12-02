import { apiRoute } from "@/server/http/api-route";
import { jsonData } from "@/server/http/responses";
import { listExpenseCategories } from "@/server/expenses/categories";

/** GET /api/expense-categories: all categories with their status and usage count. */
export const GET = apiRoute({ auth: "admin" }, async () => {
  return jsonData(await listExpenseCategories());
});
