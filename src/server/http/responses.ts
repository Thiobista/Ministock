/**
 * Consistent JSON response shapes for all API routes:
 *   success: { "data": ... }
 *   failure: { "error": { "code": "SOME_CODE", "message": "Human readable", "details"?: ... } }
 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { details?: unknown; headers?: Record<string, string> } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.headers = options.headers ?? {};
  }
}

export function jsonData<T>(data: T, init: ResponseInit = {}): Response {
  return Response.json({ data }, init);
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  options: { details?: unknown; headers?: HeadersInit } = {},
): Response {
  const body = {
    error: options.details === undefined ? { code, message } : { code, message, details: options.details },
  };
  return Response.json(body, { status, headers: options.headers });
}

export function apiErrorResponse(error: ApiError): Response {
  return jsonError(error.status, error.code, error.message, { details: error.details, headers: error.headers });
}

/** A CSV download. The file name is restricted to safe ASCII characters. */
export function csvResponse(filename: string, body: string): Response {
  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, "_");
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
