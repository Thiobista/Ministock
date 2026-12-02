/**
 * Creates the local `ministock` role and databases on a local PostgreSQL
 * server, using the credentials already in .env (DATABASE_URL and
 * DATABASE_URL_TEST). Runs psql as a superuser, which prompts for its password.
 *
 *   pnpm db:bootstrap                 # superuser "postgres"
 *   PG_SUPERUSER=admin pnpm db:bootstrap
 *
 * Local development only. On Neon/Vercel, create the role in the provider UI.
 */
import "dotenv/config";
import { spawnSync } from "node:child_process";
import path from "node:path";

function parse(name: string) {
  const raw = process.env[name];
  if (!raw) throw new Error(`${name} is not set in .env`);
  const url = new URL(raw);
  return {
    host: url.hostname,
    port: url.port || "5432",
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
  };
}

const app = parse("DATABASE_URL");
const test = parse("DATABASE_URL_TEST");

if (app.host !== test.host || app.port !== test.port || app.user !== test.user) {
  throw new Error("DATABASE_URL and DATABASE_URL_TEST must use the same host, port and role");
}
if (app.database === test.database) {
  throw new Error("DATABASE_URL_TEST must point to a different database than DATABASE_URL");
}
if (!app.password) throw new Error("DATABASE_URL must include a password for the app role");

const superuser = process.env.PG_SUPERUSER ?? "postgres";
console.log(
  `Creating role "${app.user}" and databases "${app.database}", "${test.database}" ` +
    `on ${app.host}:${app.port} as superuser "${superuser}"...`,
);

const result = spawnSync(
  "psql",
  [
    "-h", app.host,
    "-p", app.port,
    "-U", superuser,
    "-d", "postgres",
    "-v", `app_user=${app.user}`,
    "-v", `app_password=${app.password}`,
    "-v", `app_db=${app.database}`,
    "-v", `test_db=${test.database}`,
    "-f", path.join(__dirname, "bootstrap.sql"),
  ],
  { stdio: "inherit" },
);

if (result.error) throw result.error;
process.exit(result.status ?? 1);
