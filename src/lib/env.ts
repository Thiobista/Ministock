import "server-only";
import { z } from "zod";

/**
 * Server-side environment, validated once and cached.
 *
 * Parsed lazily (on first use) instead of at import time, so `next build`
 * and tooling don't crash on modules that never touch a given variable.
 * Error messages list variable NAMES only, never values.
 */

/** Optional string: blank values in .env files are treated as unset. */
const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "must be a postgresql:// connection string"),

  /** Signs admin session cookies. Generate with: openssl rand -base64 48 */
  SESSION_SECRET: z.string().min(32, "must be at least 32 characters"),

  /** Bearer token the external scheduler sends to /api/cron/*. */
  CRON_SECRET: z.string().min(16, "must be at least 16 characters"),

  // WhatsApp Cloud API: optional at boot so the app runs without Meta
  // credentials; the report sender checks completeness before each send.
  WHATSAPP_ACCESS_TOKEN: optionalString,
  WHATSAPP_PHONE_NUMBER_ID: optionalString.pipe(
    z.string().regex(/^\d+$/, "must be numeric").optional(),
  ),
  WHATSAPP_RECIPIENT_NUMBER: optionalString.pipe(
    z
      .string()
      .regex(/^\d{8,15}$/, "must be E.164 digits without '+', e.g. 2519XXXXXXXX")
      .optional(),
  ),
  WHATSAPP_TEMPLATE_NAME: optionalString,
  WHATSAPP_TEMPLATE_LANG: optionalString,
  WHATSAPP_API_VERSION: optionalString.pipe(
    z.string().regex(/^v\d+\.\d+$/, "must look like v23.0").optional(),
  ),
  WHATSAPP_APP_SECRET: optionalString,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: optionalString,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid server environment configuration:\n${problems}`);
  }
  return result.data;
}

let cached: ServerEnv | undefined;

export function getEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
