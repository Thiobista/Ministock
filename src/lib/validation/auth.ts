import { z } from "zod";

/**
 * Authentication input schemas, shared by the login form (client) and the
 * API (server). The server always re-validates; client validation is only for
 * fast feedback.
 */

export const EMAIL_MAX_LENGTH = 254;
/** Upper bound for submitted passwords: keeps hashing cost bounded (DoS guard). */
export const PASSWORD_MAX_LENGTH = 1024;
/** Minimum length for the administrator password set through the seed. */
export const ADMIN_PASSWORD_MIN_LENGTH = 12;

/** Canonical form used for storage and comparison: trimmed + lowercase. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const emailSchema = z
  .string({ error: "Email is required." })
  .trim()
  .toLowerCase()
  .min(1, "Email is required.")
  .max(EMAIL_MAX_LENGTH, "Email is too long.")
  .pipe(z.email("Enter a valid email address."));

export const loginSchema = z.strictObject({
  email: emailSchema,
  // No complexity rules here: they would reveal the password policy and are
  // irrelevant for verification. Only bound the size.
  password: z
    .string({ error: "Password is required." })
    .min(1, "Password is required.")
    .max(PASSWORD_MAX_LENGTH, "Password is too long."),
});

export type LoginInput = z.infer<typeof loginSchema>;
