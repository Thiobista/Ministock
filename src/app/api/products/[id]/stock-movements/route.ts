import { z } from "zod";
import { paginationShape } from "@/lib/validation/common";
import { stockAdjustmentSchema } from "@/lib/validation/inventory";
import { apiRoute } from "@/server/http/api-route";
import { readJsonBody } from "@/server/http/body";
import { notFound } from "@/server/http/errors";
import { readIdParam, readQuery } from "@/server/http/query";
import { jsonData } from "@/server/http/responses";
import { getProduct } from "@/server/inventory/products";
import { adjustStock, listMovements } from "@/server/inventory/stock";

type Ctx = RouteContext<"/api/products/[id]/stock-movements">;

/** GET: the product's stock ledger, newest first. */
export const GET = apiRoute({ auth: "admin" }, async ({ request }, { params }: Ctx) => {
  const productId = await readIdParam(params, "Product");
  const { page, pageSize } = readQuery(request, z.object(paginationShape));
  if (!(await getProduct(productId))) throw notFound("Product");
  return jsonData(await listMovements({ productId, page, pageSize }));
});

/**
 * POST: stock adjustment { quantityChange (signed, ≠ 0), reason, clientRequestId? }.
 * 201 when applied; 200 with replayed=true when clientRequestId was already applied;
 * 422 INSUFFICIENT_STOCK if the result would be negative; 409 for archived products.
 */
export const POST = apiRoute({ auth: "admin" }, async ({ request, admin }, { params }: Ctx) => {
  const productId = await readIdParam(params, "Product");
  const input = await readJsonBody(request, stockAdjustmentSchema);
  const result = await adjustStock(productId, input, admin.id);
  return jsonData(result, { status: result.replayed ? 200 : 201 });
});
