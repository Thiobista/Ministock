# MiniStock

Stock & financial management for a single-branch business: products, purchases,
sales, expenses, a financial dashboard and a daily WhatsApp report sent through
the Meta WhatsApp Cloud API.

> **Status:** foundation and administrator authentication are complete.
> Inventory, sales, expenses, reporting and WhatsApp modules are implemented in
> later phases.

## Stack

| Layer      | Choice                                                      |
| ---------- | ----------------------------------------------------------- |
| Framework  | Next.js 16 (App Router, Route Handlers, Cache Components)   |
| Language   | TypeScript 5.9 (`strict`, `noUncheckedIndexedAccess`)       |
| Styling    | Tailwind CSS 4                                              |
| Database   | PostgreSQL 16 locally, any managed PostgreSQL (e.g. Neon) in production |
| ORM        | Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) |
| Validation | Zod 4                                                       |
| Passwords  | Argon2id (`@node-rs/argon2`)                                |
| Tests      | Vitest (unit + integration against a real PostgreSQL test database) |

---

## 1. Prerequisites

- **Node.js** ≥ 20.19 (developed on 24.x)
- **pnpm** 10 (`corepack enable` or `npm i -g pnpm@10`)
- **PostgreSQL 16** running locally (default port 5432), with `psql` on your PATH,
  and the password of a superuser (usually `postgres`). The superuser is used
  **once**, by the bootstrap script; the app itself never uses it.

## 2. Install dependencies

```bash
pnpm install          # also runs `prisma generate` (postinstall)
```

## 3. Configure environment variables

```bash
cp .env.example .env
```

Then edit `.env`. Every variable is documented in `.env.example`. The essentials:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Application database (`ministock`). |
| `DATABASE_URL_TEST` | Integration-test database. **Name must end in `_test`.** |
| `SHADOW_DATABASE_URL` | Scratch database for `prisma migrate dev` (wiped on every run). |
| `APP_URL` | Public origin, e.g. `http://localhost:3000`. Unsafe API requests must send exactly this `Origin`. |
| `TRUSTED_PROXY_HOPS` | `0` locally; `1` on Vercel or behind one reverse proxy. Controls how the client IP is read from `X-Forwarded-For`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The administrator account created by the seed (password ≥ 12 characters). |
| `CRON_SECRET` | Bearer token for the scheduled-report endpoint (≥ 16 characters). |

The three database URLs must use the same role and password. Choose a password
of 12+ printable ASCII characters without spaces, for example:

```bash
node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))"
```

`.env` is git-ignored; never commit it.

## 4. Create the PostgreSQL role and databases

```bash
pnpm db:bootstrap
```

It prompts for the `postgres` superuser password (or uses `PGPASSWORD` /
`.pgpass`). Use another superuser with `PG_SUPERUSER=name pnpm db:bootstrap`.

What it does, using the names and password from your `.env`:

- creates the role (`ministock`) with **LOGIN only**: no SUPERUSER, CREATEDB,
  CREATEROLE, REPLICATION or BYPASSRLS;
- creates `ministock`, `ministock_test` and `ministock_shadow`, owned by that role;
- revokes the default `PUBLIC` connect privilege on all three;
- connects **as the application role** afterwards and verifies all of the above.

It is safe to run repeatedly. It never drops or alters databases or data, never
changes an existing role's password, and refuses to continue (with an explanation)
if an existing role is over-privileged or an existing database belongs to a
different role. The password is sent to PostgreSQL only as a SCRAM-SHA-256
verifier, never as plaintext on the command line or in SQL.

If the role already existed with a different password, the verification step
tells you so. To set the role's password to the one in `.env`:

```bash
pnpm db:bootstrap --sync-password
```

## 5. Run migrations

```bash
pnpm db:migrate      # development: applies migrations (uses the shadow database)
```

In production or CI use `pnpm db:deploy`, which only applies pending migrations.
The integration tests apply migrations to the test database automatically.

## 6. Generate the Prisma client

Runs automatically on `pnpm install`. After changing `prisma/schema.prisma`:

```bash
pnpm db:generate
```

## 7. Seed the administrator

```bash
pnpm db:seed
```

Creates, if missing: the administrator from `ADMIN_EMAIL`/`ADMIN_PASSWORD` (email
stored lowercase, password hashed with Argon2id), the settings row and the default
expense categories (Rent, Electricity, Water, Salary, Transport, Maintenance, Other).
Re-running changes nothing; in particular it **does not** change an existing
administrator's password. To replace it deliberately (this also signs out all
sessions):

```bash
pnpm db:seed --reset-admin-password
```

There is no registration page. The seed is the only way to create the administrator.

## 8. Start the development server

```bash
pnpm dev             # http://localhost:3000
```

Health check: `curl http://localhost:3000/api/health` → `{"data":{"status":"ok","database":"up"}}`.

## 9. Log in

Open http://localhost:3000. You are redirected to `/login`; sign in with
`ADMIN_EMAIL` and `ADMIN_PASSWORD`. Sessions last 12 hours. **Sign out** (top right)
revokes the session on the server.

## 10. Run tests

```bash
pnpm test               # unit + integration
pnpm test:unit          # no database needed
pnpm test:integration   # needs DATABASE_URL_TEST (bootstrap creates it)
pnpm check              # lint + typecheck + all tests
```

Integration tests use the real database in `DATABASE_URL_TEST`. Before deleting
anything they check that both the URL **and** the connected database name end in
`_test`; otherwise they refuse to run. They apply migrations with
`prisma migrate deploy` (non-destructive) and empty tables between tests.

## 11. Build for production

```bash
pnpm build
pnpm start
```

The build does not need runtime secrets. Configuration is validated when the
server first needs it (e.g. the first database query), and a missing or invalid
variable fails with a message naming the variable, never its value.

Production checklist:

- `APP_URL=https://your-domain` (exact origin, no trailing path).
- `TRUSTED_PROXY_HOPS=1` on Vercel or behind one reverse proxy.
- Serve over HTTPS. Production uses the `__Host-ministock_session` cookie
  (`Secure`, `HttpOnly`, `SameSite=Lax`, no `Domain`), which browsers only accept
  over HTTPS (or on `localhost`).
- Run `pnpm db:deploy`, then `pnpm db:seed` once.
- Do not set `SHADOW_DATABASE_URL` or `DATABASE_URL_TEST` in production.

## 12. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `password authentication failed for user "ministock"` (28P01) | The role's password differs from `.env`. Run `pnpm db:bootstrap --sync-password`. |
| Bootstrap: *existing application role has SUPERUSER/CREATEDB/…* | The role pre-existed with elevated privileges. Review it, then run the `ALTER ROLE` shown in the message as a superuser. |
| Bootstrap: *database … owned by a different role* | A database with that name already exists. Pick other names in `.env` or transfer ownership deliberately. |
| `prisma migrate dev`: shadow database errors | Check `SHADOW_DATABASE_URL` points to `ministock_shadow` (owned by the role). It must differ from `DATABASE_URL`. |
| `/api/health` returns 503 | Database unreachable. The server log shows only an error name/code (e.g. `ECONNREFUSED`, `28P01`). |
| `Invalid server environment configuration` | A required variable is missing or invalid; the message names it. |
| Login returns 403 `CSRF_REJECTED` | The request's `Origin` doesn't match `APP_URL`. Use the exact URL you browse to (scheme, host and port). For `curl`, add `-H "Origin: http://localhost:3000"`. |
| Login returns 429 | Too many failed attempts. Wait for the time shown (at most 15 minutes). The account is never permanently locked. |
| Signed in but immediately sent back to `/login` in production | Not served over HTTPS, so the browser rejected the `Secure` cookie. |
| Integration tests refuse to run | `DATABASE_URL_TEST` is missing or its database name doesn't end in `_test`. |

### Safe vs destructive commands

| Safe on any database | Development only. **Never against production** |
| --- | --- |
| `pnpm db:deploy`, `pnpm db:seed`, `pnpm db:generate`, `pnpm db:bootstrap` (local), `pnpm build`, `pnpm start`, `pnpm test:unit` | `pnpm db:migrate` (`prisma migrate dev`: may prompt to **reset** the database on drift), `prisma migrate reset` (**drops all data**), `pnpm test:integration` against anything but a dedicated `_test` database |

---

## Security overview

- **Passwords:** Argon2id (m = 19 MiB, t = 2, p = 1). Unknown emails are verified
  against a dummy hash so they take the same time; the response is always
  "Invalid email or password". Passwords and hashes are never logged or returned.
- **Sessions:** random 32-byte tokens in an HttpOnly cookie. The database stores
  only SHA-256(token). 12-hour fixed lifetime. Logout deletes the row.
- **Authorization:** every API route is created with `apiRoute({ auth })`, which
  validates the database session for `auth: "admin"` (`tests/unit/api-routes.test.ts`
  fails if any route bypasses it). Pages validate the session server-side (`requireAdmin`);
  `proxy.ts` only redirects requests without a cookie.
- **CSRF:** unsafe requests must carry `Origin` equal to `APP_URL` and, when sent,
  `Sec-Fetch-Site: same-origin`; JSON bodies only.
- **Login throttling** (database-backed, so it works across serverless instances):
  10 failures per IP per 15 minutes; per account, a cool-down after the 5th
  consecutive failure that doubles from 30 s up to 15 minutes. Never a permanent lock.
- **Database:** CHECK constraints enforce normalized emails, Argon2id hashes,
  SHA-256 token hashes and valid settings, in addition to application validation.

## Project layout

```
prisma/                 schema, migrations, seed CLI
scripts/db/             local PostgreSQL bootstrap (psql + SCRAM verifier)
src/app/                pages: (app)/ protected group, login/; api/ route handlers
src/components/         client components
src/lib/                shared code (env validation, dates, Zod schemas)
src/server/             server-only code: db client, auth, http helpers, seed
src/proxy.ts            navigation redirect for requests without a session cookie
tests/unit/             no database required
tests/integration/      real PostgreSQL (DATABASE_URL_TEST)
```
