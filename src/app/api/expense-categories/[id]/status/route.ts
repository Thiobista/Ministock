import { statusChangeSchema } from "@/lib/validation/common";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { readIdParam } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { setExpenseCategoryActive } from "@/server/expenses/categories";

type Ctx = RouteContext<"/api/expense-categories/[id]/status">;

/** PUT /api/expense-categories/:id/status { isActive }: archive (not selectable for new expenses) or reactivate. */
export const PUT = apiRoute({ auth: "admin" }, async ({ request }, { params }: Ctx) => {
  const id = await readIdParam(params, "Expense category");
  const { isActive } = await readJsonBody(request, statusChangeSchema);
  return jsonData(await setExpenseCategoryActive(id, isActive));
});
