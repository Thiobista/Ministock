// Prisma 7 no longer loads .env automatically; dotenv does it for the CLI.
// In production (Vercel, CI) the variables come from the real environment.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Deliberately not `env("DATABASE_URL")`: that helper throws when the
    // variable is missing, which breaks `prisma generate` (postinstall) on a
    // fresh clone or CI step without a database. Migrate/db commands still
    // fail with a clear error if the URL is absent.
    url: process.env.DATABASE_URL,
  },
});
