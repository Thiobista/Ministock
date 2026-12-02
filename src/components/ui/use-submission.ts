"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import type { ApiResult } from "@/lib/api-client";

/**
 * Submission state for API-backed forms: pending flag, field and form errors,
 * and a ref-based guard so a double click cannot send the request twice.
 */
export function useSubmission() {
  const router = useRouter();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setFieldErrors({});
    setFormError(null);
  }, []);

  const run = useCallback(async <T,>(request: () => Promise<ApiResult<T>>): Promise<ApiResult<T> | null> => {
    if (inFlight.current) return null;
    inFlight.current = true;
    setPending(true);
    setFormError(null);
    try {
      const result = await request();
      if (!result.ok && result.status === 401) {
        router.replace("/login"); // session expired or revoked
        return result;
      }
      if (result.ok) {
        setFieldErrors({});
      } else {
        setFieldErrors(result.fieldErrors);
        const hasFieldErrors = Object.keys(result.fieldErrors).length > 0;
        setFormError(hasFieldErrors && result.status === 422 ? "Please correct the highlighted fields." : result.message);
      }
      return result;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }, [router]);

  return { pending, fieldErrors, formError, setFieldErrors, setFormError, reset, run };
}

/** First message per field from a Zod flattenError result. */
export function firstErrors(fieldErrors: Record<string, string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, messages] of Object.entries(fieldErrors)) if (messages?.[0]) out[key] = messages[0];
  return out;
}
