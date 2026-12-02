/**
 * Safe error diagnostics for logs: the error class name and a short machine
 * code (e.g. Prisma "P1001", PostgreSQL "28P01", Node "ECONNREFUSED").
 *
 * Never includes messages, stacks, SQL, connection strings or causes' text,
 * because those can carry credentials, hostnames or user input.
 */
const SAFE_CODE = /^[A-Za-z0-9_]{1,32}$/;

export interface SafeErrorInfo {
  name: string;
  code?: string;
}

function readCode(value: unknown): string | undefined {
  if (typeof value === "object" && value !== null) {
    for (const key of ["code", "originalCode"] as const) {
      const candidate = (value as Record<string, unknown>)[key];
      if (typeof candidate === "string" && SAFE_CODE.test(candidate)) return candidate;
    }
  }
  return undefined;
}

export function describeError(error: unknown): SafeErrorInfo {
  const name =
    error instanceof Error && SAFE_CODE.test(error.name) ? error.name : typeof error === "object" ? "UnknownError" : typeof error;

  // Walk a few levels of `cause` / Prisma adapter metadata for a code.
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth++) {
    const code = readCode(current);
    if (code) return { name, code };
    const record = current as { cause?: unknown; meta?: { driverAdapterError?: { cause?: unknown } } };
    current = record.meta?.driverAdapterError?.cause ?? record.cause;
  }
  return { name };
}

export function logSafeError(context: string, error: unknown): void {
  console.error(`[${context}]`, describeError(error));
}
