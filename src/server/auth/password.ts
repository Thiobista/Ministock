import { randomBytes } from "node:crypto";
import { hash, verify, type Options } from "@node-rs/argon2";

/**
 * Argon2id password hashing with OWASP minimum parameters
 * (m = 19 MiB, t = 2, p = 1).
 *
 * Not marked `server-only` so the seed script (plain Node) can use it; the
 * native binding cannot be bundled for the browser in any case.
 */

// `Algorithm` is a declared const enum, which `isolatedModules` cannot
// reference; 2 is Algorithm.Argon2id. Tests assert the "$argon2id$" prefix.
const ARGON2ID: Options["algorithm"] = 2;

export const ARGON2_OPTIONS: Readonly<Options> = Object.freeze({
  algorithm: ARGON2ID,
  memoryCost: 19_456, // KiB = 19 MiB
  timeCost: 2,
  parallelism: 1,
});

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/**
 * Constant-time verification (performed inside the Argon2 library).
 * Malformed hashes verify as false instead of throwing.
 */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * A valid Argon2id hash of a random secret, computed once per process with the
 * same parameters as real hashes. Verifying against it costs the same as a
 * real verification but can never succeed.
 */
export function getDummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(32).toString("base64url"));
  return dummyHash;
}

/**
 * Verifies `password` against `passwordHash`, or against the dummy hash when
 * the account does not exist (`passwordHash === null`). Both paths run a full
 * Argon2id verification, so an unknown email is not measurably faster.
 */
export async function verifyPasswordOrDummy(passwordHash: string | null, password: string): Promise<boolean> {
  if (passwordHash === null) {
    await verifyPassword(await getDummyPasswordHash(), password);
    return false;
  }
  return verifyPassword(passwordHash, password);
}
