import { expenseUpdateSchema } from "@/lib/validation/expenses";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { getExpense, updateExpense } from "@/server/expenses/expenses";

type Ctx = RouteContext<"/api/expenses/[id]">;

/** GET /api/expenses/:id: the expense with its change history. */
export const GET = apiRoute({ auth: "admin" }, async (_ctx, { params }: Ctx) => {
  return jsonData(await getExpense(await readIdParam(params, "Expense")));
});

/**
 * PATCH /api/expenses/:id { categoryId?, amount?, description?, expenseDate?, paymentMethod? }
 * The previous values are kept as a revision. 409 EXPENSE_VOIDED for a voided expense.
 * No DELETE: expenses are voided via POST /api/expenses/:id/void.
 */
export const PATCH = apiRoute({ auth: "admin" }, async ({ request, admin }, { params }: Ctx) => {
  const id = await readIdParam(params, "Expense");
  const input = await readJsonBody(request, expenseUpdateSchema);
  return jsonData(await updateExpense(id, input, admin.id));
});
