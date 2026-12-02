# MiniStock

Stock & financial management system for a single-branch business: products,
purchases, sales, expenses, a financial dashboard, and a daily WhatsApp report
sent through the Meta WhatsApp Cloud API.

> Work in progress. Full documentation (WhatsApp setup, scheduler,
> deployment) will be completed in the final phase.

## Stack

| Layer      | Choice                                                      |
| ---------- | ----------------------------------------------------------- |
| Framework  | Next.js 16 (App Router, Route Handlers, Cache Components)   |
| Language   | TypeScript 5.9                                              |
| Styling    | Tailwind CSS 4                                              |
| Database   | PostgreSQL 16 locally / Neon in production                  |
| ORM        | Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) |
| Validation | Zod 4                                                       |
| Tests      | Vitest                                                      |

## Prerequisites

- Node.js ≥ 20.19 (developed on 24.x)
- pnpm 10
- PostgreSQL 16 running locally (default port 5432) and its superuser password

## Local setup

```bash
pnpm install                 # also runs `prisma generate`
cp .env.example .env         # then fill in the values (see comments in the file)
pnpm db:bootstrap            # creates role `ministock` + `ministock` and `ministock_test` DBs
                             # (prompts for the postgres superuser password)
pnpm dev                     # http://localhost:3000
curl http://localhost:3000/api/health   # → {"status":"ok","database":"up"}
```

`db:bootstrap` uses the role, password and database names from `DATABASE_URL`
and `DATABASE_URL_TEST`. The `ministock` role is not a superuser. It has
`CREATEDB` only so `prisma migrate dev` can create its shadow database.

## Scripts

| Script                       | Purpose                                     |
| ---------------------------- | ------------------------------------------- |
| `pnpm dev` / `build` / `start` | Next.js                                   |
| `pnpm check`                 | lint + typecheck + tests                    |
| `pnpm test`                  | Vitest (unit + integration)                 |
| `pnpm db:migrate`            | Create/apply migrations in development      |
| `pnpm db:deploy`             | Apply migrations in production/CI           |
| `pnpm db:studio`             | Prisma Studio                               |

## Security notes

- `.env*` files are gitignored; only `.env.example` is committed.
- All secrets (DB, session, cron, WhatsApp token) are read on the server
  through `src/lib/env.ts`, which is marked `server-only`.
