/**
 * Browser-side helper for calling the JSON API. Same-origin fetch, so the
 * session cookie and Origin header are sent automatically (CSRF checks pass).
 * Callers send the user to /login when `status === 401` (session expired).
 */

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: string; message: string; fieldErrors: Record<string, string> };

interface ErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: { formErrors?: string[]; fieldErrors?: Record<string, string[] | undefined> };
  };
}

export async function callApi<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const method = options.method ?? (options.body === undefined ? "GET" : "POST");
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: 0, code: "NETWORK_ERROR", message: "Could not reach the server. Check your connection.", fieldErrors: {} };
  }

  const json = (await response.json().catch(() => ({}))) as { data?: T } & ErrorBody;
  if (response.ok) return { ok: true, status: response.status, data: json.data as T };

  const fieldErrors: Record<string, string> = {};
  for (const [field, messages] of Object.entries(json.error?.details?.fieldErrors ?? {})) {
    if (messages?.[0]) fieldErrors[field] = messages[0];
  }
  const formError = json.error?.details?.formErrors?.[0];
  return {
    ok: false,
    status: response.status,
    code: json.error?.code ?? "UNKNOWN_ERROR",
    message: formError ?? json.error?.message ?? "Something went wrong. Please try again.",
    fieldErrors,
  };
}
