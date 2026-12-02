import { z } from "zod";
import { idSchema } from "@/lib/validation/common";
import { ApiError } from "@/server/http/responses";
import { notFound } from "@/server/http/errors";

/** Parses URL query parameters (first value per key) with a Zod schema; 422 on failure. */
export function readQuery<Schema extends z.ZodType>(request: Request, schema: Schema): z.output<Schema> {
  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  const result = schema.safeParse(params);
  if (!result.success) {
    const { formErrors, fieldErrors } = z.flattenError(result.error);
    throw new ApiError(422, "VALIDATION_FAILED", "Some query parameters are invalid.", {
      details: { formErrors, fieldErrors },
    });
  }
  return result.data;
}

/** Resolves an `[id]` route parameter; malformed ids cannot exist, so they are 404s. */
export async function readIdParam(params: Promise<{ id: string }>, entity: string): Promise<string> {
  const { id } = await params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) throw notFound(entity);
  return parsed.data;
}
