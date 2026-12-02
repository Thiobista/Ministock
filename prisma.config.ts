// Prisma 7 no longer loads .env automatically; dotenv does it for the CLI.
// In production (Vercel, CI) the variables come from the real environment.
import "dotenv/config";
import { defineConfig } from "prisma/config";

const url = process.env.DATABASE_URL;
const shadowDatabaseUrl = process.env.SHADOW_DATABASE_URL || undefined;

function databaseName(connectionString: string): string {
  return new URL(connectionString).pathname.replace(/^\//, "");
}

// `prisma migrate dev` wipes the shadow database. Never let it be the main one.
if (url && shadowDatabaseUrl && databaseName(url) === databaseName(shadowDatabaseUrl)) {
  throw new Error("SHADOW_DATABASE_URL must point to a different database than DATABASE_URL");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Deliberately not `env("DATABASE_URL")`: that helper throws when the
    // variable is missing, which breaks `prisma generate` (postinstall) on a
    // fresh clone or CI step without a database. Migrate/db commands still
    // fail with a clear error if the URL is absent.
    url,
    // A pre-created, app-owned shadow database lets `migrate dev` work
    // without granting the role CREATEDB. Only used by `migrate dev`.
    shadowDatabaseUrl,
  },
});
