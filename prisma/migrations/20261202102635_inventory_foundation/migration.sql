-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('OPENING', 'ADJUSTMENT', 'PURCHASE', 'SALE');

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "description" VARCHAR(500),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "contactPerson" VARCHAR(120),
    "phone" VARCHAR(30),
    "email" VARCHAR(254),
    "address" VARCHAR(500),
    "notes" VARCHAR(1000),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "sku" VARCHAR(40) NOT NULL,
    "description" VARCHAR(1000),
    "categoryId" TEXT NOT NULL,
    "costPrice" DECIMAL(12,2) NOT NULL,
    "sellingPrice" DECIMAL(12,2) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "minStockLevel" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "sequence" SERIAL NOT NULL,
    "productId" TEXT NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "quantityChange" INTEGER NOT NULL,
    "quantityAfter" INTEGER NOT NULL,
    "reason" VARCHAR(500),
    "createdById" TEXT,
    "clientRequestId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Category_isActive_name_idx" ON "Category"("isActive", "name");

-- CreateIndex
CREATE INDEX "Supplier_isActive_name_idx" ON "Supplier"("isActive", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Product_sku_key" ON "Product"("sku");

-- CreateIndex
CREATE INDEX "Product_categoryId_idx" ON "Product"("categoryId");

-- CreateIndex
CREATE INDEX "Product_isActive_name_idx" ON "Product"("isActive", "name");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_sequence_key" ON "StockMovement"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_clientRequestId_key" ON "StockMovement"("clientRequestId");

-- CreateIndex
CREATE INDEX "StockMovement_productId_sequence_idx" ON "StockMovement"("productId", "sequence");

-- CreateIndex
CREATE INDEX "StockMovement_createdAt_idx" ON "StockMovement"("createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_type_createdAt_idx" ON "StockMovement"("type", "createdAt");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Hand-written integrity rules (not expressible in the Prisma schema) ───

-- Names are stored whitespace-normalized (trimmed, inner runs collapsed to one
-- space) and are unique case-insensitively: "Soft  Drinks" = "soft drinks".
ALTER TABLE "Category" ADD CONSTRAINT "Category_name_normalized_check"
  CHECK ("name" <> '' AND "name" = regexp_replace(btrim("name"), '\s+', ' ', 'g'));
CREATE UNIQUE INDEX "Category_name_lower_key" ON "Category" (lower("name"));

ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_name_normalized_check"
  CHECK ("name" <> '' AND "name" = regexp_replace(btrim("name"), '\s+', ' ', 'g'));
CREATE UNIQUE INDEX "Supplier_name_lower_key" ON "Supplier" (lower("name"));
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_email_normalized_check"
  CHECK ("email" IS NULL OR "email" = lower(btrim("email")));

-- SKUs are stored trimmed + uppercase from a restricted alphabet, so the plain
-- unique index "Product_sku_key" is effectively case-insensitive.
ALTER TABLE "Product" ADD CONSTRAINT "Product_sku_format_check"
  CHECK ("sku" ~ '^[A-Z0-9][A-Z0-9._/-]*$');
ALTER TABLE "Product" ADD CONSTRAINT "Product_name_normalized_check"
  CHECK ("name" <> '' AND "name" = regexp_replace(btrim("name"), '\s+', ' ', 'g'));
ALTER TABLE "Product" ADD CONSTRAINT "Product_costPrice_nonnegative_check" CHECK ("costPrice" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_sellingPrice_nonnegative_check" CHECK ("sellingPrice" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_quantity_nonnegative_check" CHECK ("quantity" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_minStockLevel_nonnegative_check" CHECK ("minStockLevel" >= 0);

-- Stock ledger rules.
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_quantityAfter_nonnegative_check"
  CHECK ("quantityAfter" >= 0);
-- Only an OPENING balance may be zero; an OPENING movement starts from 0.
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_quantityChange_check"
  CHECK (CASE WHEN "type" = 'OPENING' THEN "quantityChange" >= 0 AND "quantityChange" = "quantityAfter"
              ELSE "quantityChange" <> 0 END);
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_adjustment_reason_check"
  CHECK ("type" <> 'ADJUSTMENT' OR ("reason" IS NOT NULL AND btrim("reason") <> ''));
-- Exactly one opening balance per product (enforced together with the service).
CREATE UNIQUE INDEX "StockMovement_one_opening_per_product_key"
  ON "StockMovement" ("productId") WHERE "type" = 'OPENING';

-- The ledger is append-only: rows can be inserted but never changed or removed.
-- (TRUNCATE, used only by the test suite on *_test databases, is not affected.)
CREATE FUNCTION "stock_movement_is_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'StockMovement rows are immutable (% rejected)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "StockMovement_append_only"
  BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION "stock_movement_is_append_only"();
