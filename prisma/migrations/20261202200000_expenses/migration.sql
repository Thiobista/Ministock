-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'MOBILE_MONEY', 'OTHER');

-- AlterTable
ALTER TABLE "ExpenseCategory" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "categoryId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "expenseDate" DATE NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "clientRequestId" UUID NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "voidedAt" TIMESTAMPTZ(3),
    "voidReason" VARCHAR(500),
    "voidedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseRevision" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "expenseDate" DATE NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "changedById" TEXT,
    "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Expense_number_key" ON "Expense"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_clientRequestId_key" ON "Expense"("clientRequestId");

-- CreateIndex
CREATE INDEX "Expense_expenseDate_number_idx" ON "Expense"("expenseDate", "number");

-- CreateIndex
CREATE INDEX "Expense_categoryId_expenseDate_idx" ON "Expense"("categoryId", "expenseDate");

-- CreateIndex
CREATE INDEX "Expense_voidedAt_expenseDate_idx" ON "Expense"("voidedAt", "expenseDate");

-- CreateIndex
CREATE INDEX "ExpenseRevision_expenseId_changedAt_idx" ON "ExpenseRevision"("expenseId", "changedAt");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRevision" ADD CONSTRAINT "ExpenseRevision_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRevision" ADD CONSTRAINT "ExpenseRevision_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRevision" ADD CONSTRAINT "ExpenseRevision_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Hand-written integrity rules (not expressible in the Prisma schema) ───

-- Amounts are strictly positive; descriptions are trimmed and non-blank.
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_amount_positive_check" CHECK ("amount" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_number_positive_check" CHECK ("number" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_description_check"
  CHECK (btrim("description") <> '' AND "description" = btrim("description"));
-- Void information is recorded completely or not at all.
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_void_fields_check"
  CHECK (("voidedAt" IS NULL AND "voidReason" IS NULL AND "voidedById" IS NULL)
      OR ("voidedAt" IS NOT NULL AND "voidReason" IS NOT NULL AND btrim("voidReason") <> ''));

ALTER TABLE "ExpenseRevision" ADD CONSTRAINT "ExpenseRevision_amount_positive_check" CHECK ("amount" > 0);

-- Expenses are financial records:
--   * never deleted (void instead);
--   * a voided expense can no longer be changed (and cannot be un-voided);
--   * identity and creation fields never change.
-- (TRUNCATE, used only by the test suite on *_test databases, is not affected.)
CREATE FUNCTION "expense_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Expense rows cannot be deleted; void the expense instead'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Voided expense % cannot be changed', OLD."id"
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."number" <> OLD."number"
     OR NEW."createdAt" <> OLD."createdAt"
     OR NEW."clientRequestId" <> OLD."clientRequestId"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById" THEN
    RAISE EXCEPTION 'Expense identity fields cannot be changed'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "Expense_guard" BEFORE UPDATE OR DELETE ON "Expense"
  FOR EACH ROW EXECUTE FUNCTION "expense_guard"();

-- The change history is append-only ("row_is_immutable" comes from the
-- purchases_and_sales migration).
CREATE TRIGGER "ExpenseRevision_immutable" BEFORE UPDATE OR DELETE ON "ExpenseRevision"
  FOR EACH ROW EXECUTE FUNCTION "row_is_immutable"();
