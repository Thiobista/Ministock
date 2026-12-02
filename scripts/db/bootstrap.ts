/**
 * Local PostgreSQL bootstrap for MiniStock (development machines only).
 *
 * Creates or validates the application role and three databases taken from
 * .env: DATABASE_URL (app), DATABASE_URL_TEST (tests), SHADOW_DATABASE_URL
 * (Prisma migrate dev). Runs psql as a superuser, which prompts for its own
 * password (or uses PGPASSWORD / .pgpass for that superuser).
 *
 *   pnpm db:bootstrap                       # superuser "postgres"
 *   pnpm db:bootstrap --sync-password       # also reset an EXISTING role's password to .env
 *   PG_SUPERUSER=admin pnpm db:bootstrap
 *
 * Never drops anything. On Neon/Vercel, create the role/databases in the provider UI.
 */
import "dotenv/config";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";
import { scramSha256Verifier } from "./scram";

const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

interface Target {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
  url: string;
}

function fail(message: string): never {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

function parseTarget(name: string): Target {
  const raw = process.env[name];
  if (!raw) fail(`${name} is not set (see .env.example)`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    fail(`${name} is not a valid connection URL`);
  }
  const target: Target = {
    host: url.hostname,
    port: url.port || "5432",
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    url: raw,
  };
  for (const [label, value] of [
    ["role", target.user],
    ["database", target.database],
  ] as const) {
    if (!IDENTIFIER.test(value)) {
      fail(`${name}: ${label} name must match ${IDENTIFIER} (lowercase letters, digits, underscore)`);
    }
  }
  return target;
}

const args = process.argv.slice(2).filter((a) => a !== "--");
const unknown = args.filter((a) => a !== "--sync-password");
if (unknown.length > 0) fail(`unknown option(s): ${unknown.join(", ")}`);
const syncPassword = args.includes("--sync-password");

const app = parseTarget("DATABASE_URL");
const test = parseTarget("DATABASE_URL_TEST");
const shadow = parseTarget("SHADOW_DATABASE_URL");
const all = [app, test, shadow];

if (all.some((t) => t.host !== app.host || t.port !== app.port || t.user !== app.user || t.password !== app.password)) {
  fail("DATABASE_URL, DATABASE_URL_TEST and SHADOW_DATABASE_URL must share host, port, role and password");
}
if (new Set(all.map((t) => t.database)).size !== 3) {
  fail("the app, test and shadow databases must have three different names");
}
if (!test.database.endsWith("_test")) fail("DATABASE_URL_TEST database name must end with _test");
if (app.password.length < 12) fail("the application role password in DATABASE_URL must be at least 12 characters");

let verifier: string;
try {
  verifier = scramSha256Verifier(app.password);
} catch (error) {
  fail(`DATABASE_URL password: ${(error as Error).message}`);
}

const superuser = process.env.PG_SUPERUSER ?? "postgres";
console.log(
  `Bootstrapping role "${app.user}" and databases ${all.map((t) => `"${t.database}"`).join(", ")}\n` +
    `on ${app.host}:${app.port} as "${superuser}"${syncPassword ? " (--sync-password)" : ""}\n`,
);

const result = spawnSync(
  "psql",
  [
    "-X", // ignore ~/.psqlrc
    "-h", app.host,
    "-p", app.port,
    "-U", superuser,
    "-d", "postgres",
    "-v", `app_user=${app.user}`,
    "-v", `app_db=${app.database}`,
    "-v", `test_db=${test.database}`,
    "-v", `shadow_db=${shadow.database}`,
    "-v", `sync_password=${syncPassword ? "on" : "off"}`,
    "-f", path.join(__dirname, "bootstrap.sql"),
  ],
  // Only the SCRAM verifier (not the password) is handed to psql, via env.
  { stdio: "inherit", env: { ...process.env, MINISTOCK_APP_PASSWORD_VERIFIER: verifier } },
);

if (result.error) {
  fail(`could not run psql (${(result.error as NodeJS.ErrnoException).code ?? "error"}); is it on PATH?`);
}
if (result.status !== 0) fail(`psql exited with code ${result.status}; see the message above`);

// ── Verify as the application role ─────────────────────────────────────────
async function verify(target: Target): Promise<string[]> {
  const client = new Client({ connectionString: target.url, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
  } catch (error) {
    const code = (error as { code?: string }).code ?? "error";
    return [
      code === "28P01"
        ? `cannot log in as "${target.user}" (password mismatch). If the role pre-existed, re-run with --sync-password`
        : `cannot connect to "${target.database}" (${code})`,
    ];
  }
  try {
    const { rows } = await client.query<{
      superuser: boolean;
      createdb: boolean;
      createrole: boolean;
      owner: string;
      public_connect: boolean;
    }>(
      `SELECT r.rolsuper AS superuser, r.rolcreatedb AS createdb, r.rolcreaterole AS createrole,
              pg_get_userbyid(d.datdba) AS owner,
              has_database_privilege('public', d.datname, 'CONNECT') AS public_connect
         FROM pg_roles r, pg_database d
        WHERE r.rolname = current_user AND d.datname = current_database()`,
    );
    const row = rows[0];
    if (!row) return ["verification query returned no rows"];
    const problems: string[] = [];
    if (row.superuser || row.createdb || row.createrole) problems.push("role has elevated privileges");
    if (row.owner !== target.user) problems.push(`owned by "${row.owner}"`);
    if (row.public_connect) problems.push("PUBLIC can still connect");
    return problems;
  } finally {
    await client.end().catch(() => undefined);
  }
}

void (async () => {
  let ok = true;
  console.log("\nVerification (connected as the application role):");
  for (const target of all) {
    const problems = await verify(target);
    ok &&= problems.length === 0;
    console.log(
      `  ${problems.length === 0 ? "✔" : "✖"} ${target.database}${problems.length ? ": " + problems.join("; ") : ""}`,
    );
  }
  if (!ok) fail("verification failed");
  console.log("\n✔ Bootstrap complete. Next: pnpm db:migrate (development) or pnpm db:deploy, then pnpm db:seed");
})();
