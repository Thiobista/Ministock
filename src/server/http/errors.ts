import { ApiError } from "@/server/http/responses";

/** Error factories with the project's standard codes and response shape. */

export function notFound(entity: string): ApiError {
  return new ApiError(404, "NOT_FOUND", `${entity} not found.`);
}

export function conflict(code: string, message: string, fieldErrors?: Record<string, string[]>): ApiError {
  return new ApiError(409, code, message, fieldErrors ? { details: { formErrors: [], fieldErrors } } : {});
}

/** 422 for a business-rule violation tied to specific fields. */
export function fieldError(code: string, message: string, fieldErrors: Record<string, string[]>): ApiError {
  return new ApiError(422, code, message, { details: { formErrors: [], fieldErrors } });
}
