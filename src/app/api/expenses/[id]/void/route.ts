import { expenseVoidSchema } from "@/lib/validation/expenses";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { voidExpense } from "@/server/expenses/expenses";

/**
 * POST /api/expenses/:id/void { reason }
 * Keeps the expense, records when/who/why and excludes it from all totals.
 * 409 EXPENSE_ALREADY_VOIDED if it was voided before.
 */
export const POST = apiRoute({ auth: "admin" }, async ({ request, admin }, { params }: RouteContext<"/api/expenses/[id]/void">) => {
  const id = await readIdParam(params, "Expense");
  const { reason } = await readJsonBody(request, expenseVoidSchema);
  return jsonData(await voidExpense(id, reason, admin.id));
});
