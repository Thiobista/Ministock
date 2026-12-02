/**
 * Recognizes PostgreSQL constraint violations surfaced by Prisma (driver adapter).
 * Only the constraint/index NAME is inspected; messages are never forwarded to clients.
 */

interface PrismaLikeError {
  code?: unknown;
  meta?: {
    target?: unknown;
    driverAdapterError?: { cause?: { constraint?: { index?: unknown; fields?: unknown } } };
  };
}

/** True if `error` is a unique violation (P2002) on the given index/constraint name. */
export function isUniqueViolation(error: unknown, indexName: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, meta } = error as PrismaLikeError;
  if (code !== "P2002") return false;
  const constraint = meta?.driverAdapterError?.cause?.constraint;
  if (constraint?.index === indexName) return true;
  // Fallback for engines that report the target instead of the index name.
  const target = meta?.target;
  return target === indexName || (Array.isArray(target) && target.join("_") === indexName);
}

/** True for a foreign-key violation (P2003), e.g. deleting a referenced row. */
export function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as PrismaLikeError).code === "P2003";
}
