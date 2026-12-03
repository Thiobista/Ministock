# MiniStock

Stock & financial management for a single-branch business: products, purchases,
sales, expenses, a financial dashboard and a daily WhatsApp report sent through
the Meta WhatsApp Cloud API.

> **Status:** authentication, the inventory foundation (categories, suppliers,
> products, opening stock, stock adjustments, stock movement history), purchases &
> sales, and expenses (with revenue, COGS, gross profit, expenses and net profit on
> the dashboard) are complete. Financial reports and WhatsApp reporting are
> implemented in later phases.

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

Migrations so far:

| Migration | Adds |
| --- | --- |
| `…_auth_and_settings` | User, Session, LoginAttempt, Setting, ExpenseCategory |
| `…_inventory_foundation` | Category, Supplier, Product, StockMovement (+ CHECK constraints, case-insensitive unique indexes, append-only trigger on StockMovement) |
| `…_purchases_and_sales` | Purchase, PurchaseItem, Sale, SaleItem; `StockMovement.purchaseId` / `saleId` (+ CHECK constraints, immutability triggers, deferred completeness triggers; see [Purchases & sales](#purchases--sales)) |
| `…_expenses` | Expense, ExpenseRevision, `PaymentMethod` enum; `ExpenseCategory.isActive` (default `true`, existing categories stay active) (+ CHECK constraints, no-delete/void guard trigger; see [Expenses](#expenses)) |

Updating an existing database: pull the code, then `pnpm db:migrate` (development)
or `pnpm db:deploy` (production). Migrations are additive; existing data is kept.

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

The seed creates **no** inventory data. Categories, suppliers and products are
entered through the application, so every stock figure has a real, recorded origin.

## 8. Start the development server

```bash
pnpm dev             # http://localhost:3000
```

Health check: `curl http://localhost:3000/api/health` → `{"data":{"status":"ok","database":"up"}}`.

## 9. Log in

Open http://localhost:3000. You are redirected to `/login`; sign in with
`ADMIN_EMAIL` and `ADMIN_PASSWORD`. Sessions last 12 hours. **Sign out** (top right)
revokes the session on the server.

---

## Inventory

### Modules

| Page | What you can do |
| --- | --- |
| **Dashboard** `/` | Sales revenue, cost of goods sold, gross profit, expenses, net profit, number of sales and purchase totals (today, this month and all time), recent sales, purchases and expenses, inventory value at cost, units in stock, low/out-of-stock counts, active products/categories/suppliers, low-stock list, recent stock movements. |
| **Products** `/products` | Search by name or SKU; filter by category, stock level (low / out / above minimum) and status; sort; create products with opening stock; low-stock rows highlighted. |
| **Product details** `/products/:id` | Prices, quantity, minimum stock, stock status, full stock movement history; edit details, adjust stock, archive/reactivate. |
| **Categories** `/categories` | Create, edit, archive/reactivate; delete only categories never used by a product. |
| **Suppliers** `/suppliers` | Create, edit, archive/reactivate, search by name, contact, phone or email. Suppliers are never deleted (purchases reference them). |

All lists are paginated on the server and filters live in the URL.

### Opening stock

When a product is created you enter its **opening quantity**: the stock on hand
right now. The product and an `OPENING` stock movement (`+opening`, quantity
after = opening) are stored in **one transaction**, so neither can exist without
the other. A product created with 0 units still gets an `OPENING 0 → 0` entry,
so every product's history starts with its opening balance.

### Stock adjustments

Quantity can **not** be edited on the product form; the product update API rejects
any `quantity` field (422). To correct stock (breakage, theft, recount):

1. Open the product → **Adjust stock**.
2. Choose add or remove, enter the number of units and a **reason** (required).
3. Review the resulting quantity, then **Confirm adjustment**.

The server applies it with a single guarded statement:

```sql
UPDATE "Product" SET quantity = quantity + Δ
 WHERE id = $1 AND "isActive" AND quantity + Δ >= 0
RETURNING quantity;
```

and inserts the `ADJUSTMENT` movement with the returned quantity in the same
transaction. PostgreSQL row locking serializes concurrent adjustments, so no update
is lost and stock can never become negative (a removal larger than the stock is
rejected with `INSUFFICIENT_STOCK`). Each confirmation carries an idempotency key,
so a retried request is applied only once. Archived products cannot be adjusted.

### Stock movement history

`StockMovement` is the ledger behind every quantity:

| Field | Meaning |
| --- | --- |
| `type` | `OPENING`, `ADJUSTMENT`, `PURCHASE`, `SALE` |
| `quantityChange` | signed change (`+` in, `−` out) |
| `quantityAfter` | product quantity right after this movement (quantity before = after − change, shown in the history) |
| `purchaseId` / `saleId` | the purchase or sale that caused a `PURCHASE` / `SALE` movement (required for those types, empty otherwise) |
| `reason`, `createdBy`, `createdAt` | why, who, when |
| `sequence` | ledger order (assigned under the row lock, so it reflects the real order of changes) |

Movements are **append-only**: there are no edit/delete endpoints, and a database
trigger rejects `UPDATE` and `DELETE` on the table.

### Integrity rules

- `product.quantity = SUM(quantityChange) = quantityAfter of the latest movement`,
  for every product, always. A reconciliation query (`findLedgerDiscrepancies`)
  is exercised by the tests after concurrent workloads.
- Quantities are non-negative integers; money is `Decimal(12,2)`, non-negative,
  handled as exact decimal strings in the API and summed by PostgreSQL in
  `numeric`. JavaScript floating-point is never used for money.
- SKUs are stored trimmed and uppercase, so `coke-500` and `COKE-500` are the same
  SKU (unique index). Category and supplier names are whitespace-normalized and
  unique case-insensitively (`lower(name)` unique index).
- Products and categories with history cannot be deleted (foreign keys), only
  archived. A category cannot be archived while it has active products, and an
  archived product or category must be reactivated before it can be edited.
- Low stock means `quantity ≤ minimum stock level`. Inventory value is
  `Σ quantity × current cost price` over **active** products.

### Inventory API (all require an admin session; unsafe methods require the trusted Origin)

| Method & path | Purpose |
| --- | --- |
| `GET/POST /api/categories` | List (`q`, `status`, `page`, `pageSize`) / create |
| `GET/PATCH/DELETE /api/categories/:id` | Read / edit / delete (409 if linked to products) |
| `PUT /api/categories/:id/status` | `{ isActive }` |
| `GET/POST /api/suppliers`, `GET/PATCH /api/suppliers/:id`, `PUT /api/suppliers/:id/status` | Suppliers (no delete) |
| `GET/POST /api/products` | List (`q`, `categoryId`, `stock=all\|low\|out\|in`, `status`, `sort`, paging) / create with `openingQuantity` |
| `GET/PATCH /api/products/:id`, `PUT /api/products/:id/status` | Read / edit (no quantity) / archive-reactivate |
| `GET/POST /api/products/:id/stock-movements` | Product history / adjustment `{ quantityChange, reason, clientRequestId? }` |
| `GET /api/stock-movements`, `GET /api/stock-movements/:id` | Ledger across products (`productId`, `type`, paging) / one movement |
| `GET /api/dashboard/inventory` | Inventory metrics, low-stock products, recent movements |

Responses use `{ "data": … }` or `{ "error": { "code", "message", "details"? } }`.

## Purchases & sales

### Modules

| Page | What you can do |
| --- | --- |
| **Sales** `/sales` | History with reference search (`SAL-000012` or `12`), date range, sort (newest, oldest, highest revenue), pagination. |
| **New sale** `/sales/new` | Add lines (product, quantity) with available stock, current selling price and line totals; review; confirm. |
| **Sale details** `/sales/:id` | Every item with its recorded unit price, unit cost, line total, cost total and gross profit. |
| **Purchases** `/purchases` | History with reference search (`PUR-000003`), date range, supplier filter, sort, pagination. |
| **New purchase** `/purchases/new` | Optional supplier, purchase date, lines (product, quantity, unit cost) with line totals; review; confirm. |
| **Purchase details** `/purchases/:id` | Every item with its recorded unit cost and line total. |

References are assigned by the database (`PUR-000001`, `SAL-000001`, …) and never reused.
Dates are **business dates** in Africa/Addis_Ababa (default: today; future dates are rejected).

### Purchase workflow

1. Choose a supplier (optional, must be active), the purchase date and one line per
   product: quantity (whole number ≥ 1) and the unit cost actually paid (prefilled
   with the current cost price). A product can appear on only one line.
2. **Review purchase** validates the form and shows the totals; **Confirm purchase**
   sends it with a one-time request id.
3. The server, in **one database transaction**:
   - locks the supplier and requires it active;
   - computes each line total (`quantity × unit cost`) and the purchase total with
     `Prisma.Decimal`;
   - for each product, in ascending id order, runs one guarded statement that adds
     the quantity **and sets the product's current cost price to the unit cost paid**:
     ```sql
     UPDATE "Product" SET quantity = quantity + q, "costPrice" = unitCost
      WHERE id = $1 AND "isActive" AND quantity + q <= max
     RETURNING quantity, name, sku;
     ```
   - inserts the purchase, its items (product name, SKU, unit cost and line total as
     **snapshots**) and one `PURCHASE` stock movement per item.
4. Any failure (unknown/archived supplier or product, invalid values) rolls back
   everything: no purchase, no items, no stock or cost change.

The selling price is not changed by a purchase.

### Sales workflow

1. Choose the sale date and one line per product with a quantity. The form shows the
   available stock and the current selling price; it warns if a quantity exceeds the
   stock shown, but the server decides.
2. **Review sale** → **Confirm sale** (one-time request id).
3. The server, in **one database transaction**, for each product in ascending id order:
   ```sql
   UPDATE "Product" SET quantity = quantity - q
    WHERE id = $1 AND "isActive" AND quantity >= q
   RETURNING quantity, name, sku, "sellingPrice", "costPrice";
   ```
   If any line matches no row, the **whole sale is rejected** (`INSUFFICIENT_STOCK`,
   naming the product and the available quantity) and nothing is stored. Otherwise
   it computes, with `Prisma.Decimal`, each line total (`quantity × selling price`) and
   cost total (`quantity × cost price`), then inserts the sale, its items (name, SKU,
   unit price, unit cost, line total, cost total) and one `SALE` movement per item.

**Prices come from the database, never from the browser.** The sale price is the
product's current selling price at the moment of sale; there is no price override.
Requests that include prices, costs or totals are rejected (422). To sell at a
different price, change the product's selling price first.

**Concurrency.** The guarded `UPDATE` is evaluated by PostgreSQL against the latest
committed row under a row lock, so simultaneous sales of the same product are
serialized and can never oversell; a product's stock never becomes negative. All
writers lock products in ascending id order, so multi-item purchases and sales
cannot deadlock each other. Movements are inserted while the rows are still locked,
so the ledger `sequence` reflects the real order of stock changes.

**Duplicate submissions.** Each confirmation carries a `clientRequestId` (UUID,
required, unique per table). Re-sending the same id returns the original purchase or
sale with `replayed: true` (HTTP 200) and changes nothing, including when the retries
arrive simultaneously.

### Financial definitions

All amounts are `Decimal` in PostgreSQL and in the server; the API returns exact
decimal strings. JavaScript floating-point is never used for money (form previews use
integer-cent `BigInt` arithmetic; the server recomputes everything).

| Figure | Definition |
| --- | --- |
| Revenue | Σ sale item line totals (`quantity × unit price snapshot`) |
| Cost of goods sold (COGS) | Σ sale item cost totals (`quantity × unit cost snapshot`) |
| Gross profit | Revenue − COGS (can be negative) |
| Operating expenses | Σ expense amounts, **voided expenses excluded** (see [Expenses](#expenses)) |
| Net profit | Gross profit − operating expenses |
| Purchase total | Σ purchase item line totals |
| Inventory value | Σ current quantity × current cost price (active products) |

Purchases are **inventory acquisitions, not expenses**: they are reported separately
and never subtracted from gross or net profit (their cost reaches profit through COGS
when the goods are sold). The dashboard shows each figure for **today** (the current
Addis Ababa business date, matched against the transaction date), **this month** (the
first of the current business month up to today) and **all time**.

Worked example: a product costs 100, sells for 150 and has 20 units. A purchase of
10 units at 110 → 30 units, current cost 110. A sale of 2 units records unit price
150 and unit cost 110: revenue 300, COGS 220, gross profit 80, 28 units left. Changing
the product's prices afterwards does not change that sale.

### Historical snapshots

Purchase and sale items store the product name, SKU, quantity, unit price/cost and
totals as they were at the time of the transaction. Detail pages and all financial
figures read these snapshots, never the product's current prices.

### Integrity rules (database-enforced)

- `Purchase`, `PurchaseItem`, `Sale`, `SaleItem` rows are **immutable**: a trigger
  rejects `UPDATE` and `DELETE`. There are no edit/delete endpoints.
- Deferred constraint triggers check at **COMMIT** that every purchase/sale has at
  least one item, that its header totals equal the sum of its items, and that every
  item has exactly one matching `PURCHASE`/`SALE` movement (same product and
  quantity). A purchase or sale can therefore never be stored without its stock
  movements, even by code that bypasses the services.
- `lineTotal = quantity × unit price/cost` and `costTotal = quantity × unit cost` are
  CHECK constraints; quantities are > 0 and amounts ≥ 0.
- A `PURCHASE` movement must reference a purchase and add stock; a `SALE` movement
  must reference a sale and remove stock; other types reference neither.
- One line per product per transaction (unique indexes on items and movements).
- Foreign keys are `RESTRICT`: products, suppliers, purchases and sales with history
  cannot be deleted.

### Purchases & sales API (admin session required; POST requires the trusted Origin)

| Method & path | Purpose |
| --- | --- |
| `GET /api/purchases` | List: `q` (reference), `from`, `to` (YYYY-MM-DD, inclusive), `supplierId`, `sort=newest\|oldest\|total`, `page`, `pageSize` |
| `POST /api/purchases` | `{ supplierId?, purchaseDate, notes?, items: [{ productId, quantity, unitCost }], clientRequestId }` → 201 `{ purchase, replayed: false }`, or 200 `replayed: true` |
| `GET /api/purchases/:id` | Purchase with items (snapshots) |
| `GET /api/sales` | List: `q`, `from`, `to`, `sort`, `page`, `pageSize` |
| `POST /api/sales` | `{ saleDate, notes?, items: [{ productId, quantity }], clientRequestId }` → 201 / 200 replayed; 422 `INSUFFICIENT_STOCK`, `PRODUCT_ARCHIVED`, `PRODUCT_NOT_FOUND`, `VALIDATION_FAILED` |
| `GET /api/sales/:id` | Sale with items (price and cost snapshots, gross profit) |
| `GET /api/dashboard/financial` | `{ metrics: { businessDate, today, allTime }, recentSales, recentPurchases }` |

Line-specific errors use field keys such as `items.2.quantity` (index in the request).

### Limitations

- **No voiding or cancellation.** Recorded purchases and sales are permanent. A
  mistaken entry has to be compensated with a stock adjustment (with a reason), and
  its amounts remain in revenue/purchase totals. Proper voiding (compensating
  movements, void status excluded from totals, audit trail) is planned for a later phase.
- No per-sale price override or discounts; the selling price is the product's current price.
- A replayed `clientRequestId` returns the originally recorded transaction even if the
  retried payload differs (the client generates a new id for every reviewed submission).
- Purchases do not support partial receipts, returns or supplier payments; there is no
  customer management.
- Forms list up to 1,000 active products.

## Expenses

Operating costs of running the business (rent, salaries, utilities, …). They reduce
**net profit**. Stock bought for resale is **not** an expense: record it as a purchase.

### Pages

| Page | What you can do |
| --- | --- |
| **Expenses** `/expenses` | History with date, description, category, payment method, amount, status and actions. Search by description (or `EXP-000012`), filter by category, date range and status (all / recorded / voided), sort by date or amount, pagination, clear filters. A summary shows the **total for the selected filters/period**, voided expenses excluded. |
| **New expense** `/expenses/new` | Category, amount (ETB), description, expense date (defaults to today in Addis Ababa), payment method. |
| **Expense details** `/expenses/:id` | All fields, who recorded/changed it, void information, and the **change history** (values before each edit). Edit and Void buttons while the expense is not voided. |
| **Edit expense** `/expenses/:id/edit` | Change category, amount, description, date or payment method. Voided expenses cannot be edited. |
| **Expense categories** `/expenses/categories` | Archive / reactivate categories, with usage counts. |

### Categories and payment methods

Categories are the `ExpenseCategory` rows created by `pnpm db:seed`: **Rent, Electricity,
Water, Salary, Transport, Maintenance, Other**. A category is never deleted. Archiving it
keeps it on existing expenses (and in all totals) but removes it from the choices for new
expenses; an existing expense may keep an archived category when edited, but cannot be
switched to one.

Payment methods: **Cash**, **Bank transfer**, **Mobile money**, **Other**.

### Rules

- Amount: ETB, greater than zero, at most 2 decimal places, up to 9,999,999,999.99
  (`Decimal(12,2)`). Amounts are exact decimal strings end to end; JavaScript
  floating-point is never used. Zero/negative amounts are rejected by the API and by a
  database CHECK constraint.
- Description is required (max 500 characters). The expense date is a business date
  (Addis Ababa), not in the future.
- Only these fields are accepted; totals, profit or status sent by a client are rejected (422).
- Every new expense carries a client-generated `clientRequestId`: a double click or a
  retried request records the expense once (the retry returns it with `replayed: true`).
- Recording an expense never changes products, stock or the stock ledger.

### Editing and voiding

- **Edit:** the previous values (category, amount, description, date, payment method)
  are stored as an `ExpenseRevision` in the same transaction, together with who changed
  it and when. The detail page shows this history. Revisions cannot be changed or deleted.
- **Void** (instead of delete): requires a reason. The expense stays in the history with
  `voidedAt`, `voidedBy` and `voidReason`, is shown as **Voided**, and is excluded from
  every total (expense history total, dashboard expenses and net profit).
- A voided expense cannot be edited, voided again (409 `EXPENSE_ALREADY_VOIDED`) or
  restored. Two simultaneous void requests cannot both succeed.
- The database enforces this too: expenses cannot be deleted, a voided expense cannot be
  updated, identity fields (`number`, `createdAt`, `createdById`, `clientRequestId`)
  never change, and void fields are always set together.

### Expenses API (admin session required; unsafe methods require the trusted Origin)

| Method & path | Purpose |
| --- | --- |
| `GET /api/expenses` | List: `q`, `categoryId`, `from`, `to` (YYYY-MM-DD, inclusive), `status=all\|recorded\|voided`, `sort=newest\|oldest\|amount_desc\|amount_asc`, `page`, `pageSize`. Also returns `periodTotal` / `periodCount` (not voided, all pages). |
| `POST /api/expenses` | `{ categoryId, amount, description, expenseDate, paymentMethod, clientRequestId }` → 201 `{ expense, replayed: false }` or 200 `replayed: true`; 422 `VALIDATION_FAILED`, `CATEGORY_NOT_FOUND`, `CATEGORY_INACTIVE` |
| `GET /api/expenses/:id` | Expense with its change history |
| `PATCH /api/expenses/:id` | Any of `categoryId, amount, description, expenseDate, paymentMethod`; 409 `EXPENSE_VOIDED` |
| `POST /api/expenses/:id/void` | `{ reason }`; 409 `EXPENSE_ALREADY_VOIDED` |
| `GET /api/expense-categories` | Categories with status and usage count |
| `PUT /api/expense-categories/:id/status` | `{ isActive }` |
| `GET /api/dashboard/financial` | Now also `expensesTotal`, `expensesCount`, `netProfit`, and a `thisMonth` period |

There is no `DELETE` endpoint for expenses.

### Setup

Apply the new migration (additive; existing data and categories are kept):

```bash
pnpm db:migrate      # development (or pnpm db:deploy in production)
pnpm db:seed         # only needed if the expense categories are missing
```

### Limitations

- Expenses are single-currency (ETB); there are no recurring expenses, attachments
  (receipts) or approval workflow.
- New categories cannot be created in the UI (the seven defaults cover the current needs).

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

The purchase and sales suites (`tests/integration/purchases.test.ts`, `sales.test.ts`,
`financial-dashboard.test.ts`) cover totals, snapshots, validation, idempotency,
rollback of partially applied transactions, concurrent sales (no overselling),
ledger reconciliation, database integrity triggers, authentication and CSRF.
`tests/integration/expenses.test.ts` covers expense validation, archived categories,
idempotency, edits with history, voiding (including concurrent voids), filters and
period totals, net profit (voided expenses and purchases not subtracted), exact decimal
sums, Addis Ababa day/month boundaries, authentication and CSRF.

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
  SHA-256 token hashes, valid settings, non-negative prices and quantities, SKU
  format and ledger consistency, in addition to application validation. Stock
  movements are append-only (trigger).

## Project layout

```
prisma/                 schema, migrations, seed CLI
scripts/db/             local PostgreSQL bootstrap (psql + SCRAM verifier)
src/app/                pages: (app)/ protected group (dashboard, sales, purchases, expenses,
                        products, categories, suppliers), login/; api/ route handlers
src/components/         shared UI (ui/ primitives, movement table, status toggle, nav)
src/lib/                shared code (env validation, dates, money formatting, Zod schemas)
src/server/             server-only code: db client, auth, http helpers, seed,
                        inventory/ services (categories, suppliers, products, stock, dashboard),
                        transactions/ services (purchases, sales, financials),
                        expenses/ services (expenses, expense categories)
src/proxy.ts            navigation redirect for requests without a session cookie
tests/unit/             no database required
tests/integration/      real PostgreSQL (DATABASE_URL_TEST)
```
#   M i n i s t o c k  
 