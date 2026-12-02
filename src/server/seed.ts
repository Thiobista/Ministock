import type { PrismaClient } from "@/generated/prisma/client";
import { normalizeEmail } from "@/lib/validation/auth";
import { hashPassword } from "@/server/auth/password";

/**
 * Idempotent baseline data: the single administrator, the settings row and the
 * default expense categories. Safe to run any number of times.
 *
 * Not `server-only`: it runs from the seed CLI (plain Node) and from tests.
 */

export const DEFAULT_EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity",
  "Water",
  "Salary",
  "Transport",
  "Maintenance",
  "Other",
] as const;

export interface SeedOptions {
  adminEmail: string;
  /** Plaintext; validated by the caller, hashed here, never logged. */
  adminPassword: string;
  /** Replace an existing administrator's password. Off by default. */
  resetAdminPassword?: boolean;
}

export interface SeedSummary {
  admin: "created" | "unchanged" | "password-reset";
  settingsCreated: boolean;
  expenseCategoriesCreated: number;
}

export class SeedConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedConflictError";
  }
}

export async function runSeed(db: PrismaClient, options: SeedOptions): Promise<SeedSummary> {
  const email = normalizeEmail(options.adminEmail);

  // Hash outside the transaction (Argon2 is deliberately slow); only used if needed.
  const existingUsers = await db.user.findMany({ select: { id: true, email: true }, take: 2 });
  const needsHash = existingUsers.length === 0 || options.resetAdminPassword === true;
  const passwordHash = needsHash ? await hashPassword(options.adminPassword) : null;

  return db.$transaction(async (tx) => {
    // Re-read inside the transaction; the single-admin rule is checked here.
    const users = await tx.user.findMany({ select: { id: true, email: true }, take: 2 });
    let admin: SeedSummary["admin"];

    if (users.length === 0) {
      if (!passwordHash) throw new Error("internal: password hash missing");
      await tx.user.create({ data: { email, passwordHash } });
      admin = "created";
    } else {
      const [existing] = users;
      if (users.length > 1 || !existing || existing.email !== email) {
        throw new SeedConflictError(
          "An administrator account with a different email already exists. MiniStock supports a single " +
            "administrator; set ADMIN_EMAIL to the existing account's email.",
        );
      }
      if (options.resetAdminPassword) {
        if (!passwordHash) throw new Error("internal: password hash missing");
        await tx.user.update({ where: { id: existing.id }, data: { passwordHash } });
        // A password reset ends every existing session.
        await tx.session.deleteMany({ where: { userId: existing.id } });
        admin = "password-reset";
      } else {
        admin = "unchanged";
      }
    }

    const settingsCreated =
      (await tx.setting.createMany({ data: [{ id: 1 }], skipDuplicates: true })).count === 1;

    const { count: expenseCategoriesCreated } = await tx.expenseCategory.createMany({
      data: DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ name, isDefault: true })),
      skipDuplicates: true,
    });

    return { admin, settingsCreated, expenseCategoriesCreated };
  });
}
