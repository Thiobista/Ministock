/**
 * Seed CLI.
 *
 *   pnpm db:seed                           # create admin/settings/categories if missing
 *   pnpm db:seed --reset-admin-password    # also replace the admin password with ADMIN_PASSWORD
 *
 * Reads DATABASE_URL, ADMIN_EMAIL and ADMIN_PASSWORD. Never prints the password.
 */
import "dotenv/config";
import { z } from "zod";
import { ADMIN_PASSWORD_MIN_LENGTH, emailSchema, PASSWORD_MAX_LENGTH } from "../src/lib/validation/auth";
import { createPrismaClient } from "../src/server/prisma-client";
import { runSeed, SeedConflictError } from "../src/server/seed";

const seedEnvSchema = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgresql:// connection string"),
  ADMIN_EMAIL: emailSchema,
  ADMIN_PASSWORD: z
    .string({ error: "is required" })
    .min(ADMIN_PASSWORD_MIN_LENGTH, `must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH, "is too long"),
});

async function main(): Promise<number> {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  const unknown = args.filter((arg) => arg !== "--reset-admin-password");
  if (unknown.length > 0) {
    console.error(`Unknown option(s): ${unknown.join(", ")}`);
    return 1;
  }

  const parsed = seedEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error("Invalid seed configuration:");
    for (const issue of parsed.error.issues) console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
    return 1;
  }
  const env = parsed.data;

  const db = createPrismaClient(env.DATABASE_URL);
  try {
    const summary = await runSeed(db, {
      adminEmail: env.ADMIN_EMAIL,
      adminPassword: env.ADMIN_PASSWORD,
      resetAdminPassword: args.includes("--reset-admin-password"),
    });
    const adminLine = {
      created: `created (${env.ADMIN_EMAIL})`,
      unchanged: `already exists (${env.ADMIN_EMAIL}); password unchanged`,
      "password-reset": `password replaced and all sessions revoked (${env.ADMIN_EMAIL})`,
    }[summary.admin];
    console.log("Seed complete:");
    console.log(`  administrator:      ${adminLine}`);
    console.log(`  settings:           ${summary.settingsCreated ? "created with defaults" : "already present"}`);
    console.log(`  expense categories: ${summary.expenseCategoriesCreated} created`);
    return 0;
  } catch (error) {
    if (error instanceof SeedConflictError) {
      console.error(`Seed refused: ${error.message}`);
    } else {
      const code = (error as { code?: unknown }).code;
      console.error(`Seed failed (${error instanceof Error ? error.name : "error"}${typeof code === "string" ? ` ${code}` : ""}).`);
    }
    return 1;
  } finally {
    await db.$disconnect();
  }
}

main().then((code) => process.exit(code));
