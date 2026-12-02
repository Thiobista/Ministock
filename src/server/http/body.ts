import { z } from "zod";
import { ApiError } from "@/server/http/responses";

const MAX_JSON_BODY_BYTES = 64 * 1024;

/**
 * Reads and validates a JSON request body.
 *
 * - 415 if the body is not declared as application/json (also part of the CSRF
 *   posture: cross-site HTML forms cannot send JSON without a CORS preflight)
 * - 413 if the body is larger than 64 KiB
 * - 400 if it is not valid JSON
 * - 422 with per-field messages if it fails the schema
 */
export async function readJsonBody<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.output<Schema>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(contentType)) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Request body must be JSON (Content-Type: application/json).");
  }

  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_JSON_BODY_BYTES) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body is not valid JSON.");
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    const { formErrors, fieldErrors } = z.flattenError(result.error);
    throw new ApiError(422, "VALIDATION_FAILED", "Some fields are invalid.", {
      details: { formErrors, fieldErrors },
    });
  }
  return result.data;
}
