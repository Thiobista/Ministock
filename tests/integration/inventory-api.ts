import { apiRequest, routeParams } from "./helpers";

/** Minimal caller for route handlers in tests: real Request, real apiRoute pipeline. */
export type Handler = (request: Request, context: never) => Promise<Response>;

export interface ApiCallResult<T = unknown> {
  status: number;
  body: T;
}

export interface Envelope<T> {
  data: T;
}

export interface ErrorEnvelope {
  error: { code: string; message: string; details?: { formErrors: string[]; fieldErrors: Record<string, string[]> } };
}

export function makeApi(cookie: () => string) {
  return async function api<T = unknown>(
    handler: Handler,
    path: string,
    options: { method?: string; body?: unknown; params?: Record<string, string>; origin?: string | null; noAuth?: boolean } = {},
  ): Promise<ApiCallResult<T>> {
    const method = options.method ?? (options.body === undefined ? "GET" : "POST");
    const request = apiRequest(path, {
      method,
      body: options.body,
      cookie: options.noAuth ? null : cookie(),
      origin: options.origin,
    });
    const context = (options.params ? routeParams(options.params) : undefined) as never;
    const response = await handler(request, context);
    return { status: response.status, body: (await response.json()) as T };
  };
}
