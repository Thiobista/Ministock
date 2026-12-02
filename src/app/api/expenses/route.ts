import { expenseCreateSchema, expenseListQuerySchema } from "@/lib/validation/expenses";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readQuery } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { createExpense, listExpenses } from "@/server/expenses/expenses";

/**
 * GET /api/expenses?q=&categoryId=&from=YYYY-MM-DD&to=YYYY-MM-DD&status=all|recorded|voided
 *                  &sort=newest|oldest|amount_desc|amount_asc&page=&pageSize=
 * Includes periodTotal/periodCount: the sum of NOT voided expenses matching the filters.
 */
export const GET = apiRoute({ auth: "admin" }, async ({ request }) => {
  return jsonData(await listExpenses(readQuery(request, expenseListQuerySchema)));
});

/**
 * POST /api/expenses { categoryId, amount, description, expenseDate, paymentMethod, clientRequestId }
 * 201 when recorded; 200 with replayed=true when clientRequestId was already recorded;
 * 422 for invalid input or an unknown/archived category.
 */
export const POST = apiRoute({ auth: "admin" }, async ({ request, admin }) => {
  const input = await readJsonBody(request, expenseCreateSchema);
  const result = await createExpense(input, admin.id);
  return jsonData(result, { status: result.replayed ? 200 : 201 });
});
