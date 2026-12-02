import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";

/**
 * Builds a PostgreSQL SCRAM-SHA-256 password verifier
 * (`SCRAM-SHA-256$<iterations>:<salt>$<StoredKey>:<ServerKey>`, RFC 5802/7677).
 *
 * PostgreSQL stores pre-hashed verifiers passed to CREATE/ALTER ROLE ... PASSWORD
 * as-is, so the plaintext password never reaches the server.
 * PostgreSQL applies SASLprep to non-ASCII passwords; callers must restrict
 * passwords to printable ASCII so no normalization is needed.
 */
export function scramSha256Verifier(password: string, iterations = 4096, salt = randomBytes(16)): string {
  if (!/^[\x21-\x7e]+$/.test(password)) {
    throw new Error("password must be printable ASCII without spaces");
  }
  const saltedPassword = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", saltedPassword).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", saltedPassword).update("Server Key").digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}
