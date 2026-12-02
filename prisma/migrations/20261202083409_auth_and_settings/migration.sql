-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userAgent" VARCHAR(512),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "ip" VARCHAR(45),
    "email" VARCHAR(254) NOT NULL,
    "success" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "businessName" VARCHAR(120) NOT NULL DEFAULT 'MiniStock',
    "reportEnabled" BOOLEAN NOT NULL DEFAULT true,
    "reportTime" CHAR(5) NOT NULL DEFAULT '08:00',
    "recipientNumber" VARCHAR(15),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "LoginAttempt_email_createdAt_idx" ON "LoginAttempt"("email", "createdAt");

-- CreateIndex
CREATE INDEX "LoginAttempt_ip_createdAt_idx" ON "LoginAttempt"("ip", "createdAt");

-- CreateIndex
CREATE INDEX "LoginAttempt_createdAt_idx" ON "LoginAttempt"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_name_key" ON "ExpenseCategory"("name");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── CHECK constraints (not expressible in the Prisma schema) ──────────────
-- Prisma does not manage CHECK constraints, so they are added here by hand.

-- Emails are stored normalized; the application normalizes, the database enforces.
ALTER TABLE "User" ADD CONSTRAINT "User_email_normalized_check"
  CHECK ("email" = lower(btrim("email")) AND "email" <> '');

-- Argon2id PHC strings only; guards against storing plaintext by mistake.
ALTER TABLE "User" ADD CONSTRAINT "User_passwordHash_argon2id_check"
  CHECK ("passwordHash" LIKE '$argon2id$%');

-- Only lowercase hex SHA-256 digests may be stored, never raw tokens.
ALTER TABLE "Session" ADD CONSTRAINT "Session_tokenHash_sha256_check"
  CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');

ALTER TABLE "Session" ADD CONSTRAINT "Session_expiresAt_after_createdAt_check"
  CHECK ("expiresAt" > "createdAt");

ALTER TABLE "LoginAttempt" ADD CONSTRAINT "LoginAttempt_email_normalized_check"
  CHECK ("email" = lower(btrim("email")));

-- Singleton settings row.
ALTER TABLE "Setting" ADD CONSTRAINT "Setting_singleton_check" CHECK ("id" = 1);

-- "HH:mm", 24-hour clock.
ALTER TABLE "Setting" ADD CONSTRAINT "Setting_reportTime_format_check"
  CHECK ("reportTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- E.164 digits without '+'.
ALTER TABLE "Setting" ADD CONSTRAINT "Setting_recipientNumber_format_check"
  CHECK ("recipientNumber" IS NULL OR "recipientNumber" ~ '^[0-9]{8,15}$');

ALTER TABLE "Setting" ADD CONSTRAINT "Setting_businessName_not_blank_check"
  CHECK (btrim("businessName") <> '');

ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_name_not_blank_check"
  CHECK (btrim("name") <> '' AND "name" = btrim("name"));
