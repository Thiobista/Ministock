-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "purchaseId" TEXT,
ADD COLUMN     "saleId" TEXT;

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "supplierId" TEXT,
    "purchaseDate" DATE NOT NULL,
    "notes" VARCHAR(1000),
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "itemCount" INTEGER NOT NULL,
    "createdById" TEXT,
    "clientRequestId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseItem" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" VARCHAR(120) NOT NULL,
    "productSku" VARCHAR(40) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL,
    "lineTotal" DECIMAL(15,2) NOT NULL,

    CONSTRAINT "PurchaseItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sale" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "saleDate" DATE NOT NULL,
    "notes" VARCHAR(1000),
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "totalCost" DECIMAL(15,2) NOT NULL,
    "itemCount" INTEGER NOT NULL,
    "createdById" TEXT,
    "clientRequestId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleItem" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" VARCHAR(120) NOT NULL,
    "productSku" VARCHAR(40) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL,
    "lineTotal" DECIMAL(15,2) NOT NULL,
    "costTotal" DECIMAL(15,2) NOT NULL,

    CONSTRAINT "SaleItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_number_key" ON "Purchase"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_clientRequestId_key" ON "Purchase"("clientRequestId");

-- CreateIndex
CREATE INDEX "Purchase_purchaseDate_number_idx" ON "Purchase"("purchaseDate", "number");

-- CreateIndex
CREATE INDEX "Purchase_supplierId_idx" ON "Purchase"("supplierId");

-- CreateIndex
CREATE INDEX "PurchaseItem_productId_idx" ON "PurchaseItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseItem_purchaseId_productId_key" ON "PurchaseItem"("purchaseId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_number_key" ON "Sale"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_clientRequestId_key" ON "Sale"("clientRequestId");

-- CreateIndex
CREATE INDEX "Sale_saleDate_number_idx" ON "Sale"("saleDate", "number");

-- CreateIndex
CREATE INDEX "SaleItem_productId_idx" ON "SaleItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleItem_saleId_productId_key" ON "SaleItem"("saleId", "productId");

-- CreateIndex
CREATE INDEX "StockMovement_purchaseId_idx" ON "StockMovement"("purchaseId");

-- CreateIndex
CREATE INDEX "StockMovement_saleId_idx" ON "StockMovement"("saleId");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Hand-written integrity rules (not expressible in the Prisma schema) ───

-- A PURCHASE movement belongs to exactly one purchase and adds stock; a SALE
-- movement belongs to exactly one sale and removes stock. OPENING/ADJUSTMENT
-- movements reference neither. (Existing rows are OPENING/ADJUSTMENT with
-- NULL links, so they satisfy these constraints.)
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_transaction_link_check"
  CHECK ((("type" = 'PURCHASE') = ("purchaseId" IS NOT NULL))
     AND (("type" = 'SALE') = ("saleId" IS NOT NULL)));
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_transaction_direction_check"
  CHECK (("type" <> 'PURCHASE' OR "quantityChange" > 0)
     AND ("type" <> 'SALE' OR "quantityChange" < 0));
-- One movement per product per purchase / sale (mirrors the item unique keys).
CREATE UNIQUE INDEX "StockMovement_purchase_product_key"
  ON "StockMovement" ("purchaseId", "productId") WHERE "purchaseId" IS NOT NULL;
CREATE UNIQUE INDEX "StockMovement_sale_product_key"
  ON "StockMovement" ("saleId", "productId") WHERE "saleId" IS NOT NULL;

-- Amounts and line arithmetic (exact numeric comparison, no rounding).
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_values_check"
  CHECK ("number" > 0 AND "totalAmount" >= 0 AND "itemCount" >= 1);
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_notes_check"
  CHECK ("notes" IS NULL OR btrim("notes") <> '');
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_values_check"
  CHECK ("quantity" > 0 AND "unitCost" >= 0 AND "lineTotal" = "quantity" * "unitCost");
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_values_check"
  CHECK ("number" > 0 AND "totalAmount" >= 0 AND "totalCost" >= 0 AND "itemCount" >= 1);
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_notes_check"
  CHECK ("notes" IS NULL OR btrim("notes") <> '');
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_values_check"
  CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "unitCost" >= 0
     AND "lineTotal" = "quantity" * "unitPrice"
     AND "costTotal" = "quantity" * "unitCost");

-- Recorded purchases and sales are permanent: rows can be inserted, never
-- changed or removed. (TRUNCATE, used only by the test suite on *_test
-- databases, is not affected.)
CREATE FUNCTION "row_is_immutable"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable (% rejected)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "Purchase_immutable" BEFORE UPDATE OR DELETE ON "Purchase"
  FOR EACH ROW EXECUTE FUNCTION "row_is_immutable"();
CREATE TRIGGER "PurchaseItem_immutable" BEFORE UPDATE OR DELETE ON "PurchaseItem"
  FOR EACH ROW EXECUTE FUNCTION "row_is_immutable"();
CREATE TRIGGER "Sale_immutable" BEFORE UPDATE OR DELETE ON "Sale"
  FOR EACH ROW EXECUTE FUNCTION "row_is_immutable"();
CREATE TRIGGER "SaleItem_immutable" BEFORE UPDATE OR DELETE ON "SaleItem"
  FOR EACH ROW EXECUTE FUNCTION "row_is_immutable"();

-- Completeness, checked at COMMIT (deferred): a purchase/sale is stored only
-- together with all of its items and one matching stock movement per item,
-- and its header totals equal the sum of its items. Inserting a header, an
-- item or a linked movement in any other combination aborts the transaction.
CREATE FUNCTION "assert_purchase_consistent"(p_id text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  header RECORD;
  item_count int;
  item_total numeric;
  movement_count int;
  unmatched int;
BEGIN
  SELECT "itemCount", "totalAmount" INTO header FROM "Purchase" WHERE "id" = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT COUNT(*), COALESCE(SUM("lineTotal"), 0) INTO item_count, item_total
    FROM "PurchaseItem" WHERE "purchaseId" = p_id;
  SELECT COUNT(*) INTO movement_count FROM "StockMovement" WHERE "purchaseId" = p_id;
  SELECT COUNT(*) INTO unmatched
    FROM "PurchaseItem" i
   WHERE i."purchaseId" = p_id
     AND NOT EXISTS (SELECT 1 FROM "StockMovement" m
                      WHERE m."purchaseId" = p_id
                        AND m."productId" = i."productId"
                        AND m."quantityChange" = i."quantity");
  IF item_count <> header."itemCount" OR item_total <> header."totalAmount"
     OR movement_count <> item_count OR unmatched <> 0 THEN
    RAISE EXCEPTION 'Purchase % is inconsistent with its items or stock movements', p_id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
END;
$$;

CREATE FUNCTION "purchase_consistency_trigger"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'Purchase' THEN
    PERFORM "assert_purchase_consistent"(NEW."id");
  ELSE
    PERFORM "assert_purchase_consistent"(NEW."purchaseId");
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "Purchase_consistent" AFTER INSERT ON "Purchase"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION "purchase_consistency_trigger"();
CREATE CONSTRAINT TRIGGER "PurchaseItem_consistent" AFTER INSERT ON "PurchaseItem"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION "purchase_consistency_trigger"();
CREATE CONSTRAINT TRIGGER "StockMovement_purchase_consistent" AFTER INSERT ON "StockMovement"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."purchaseId" IS NOT NULL)
  EXECUTE FUNCTION "purchase_consistency_trigger"();

CREATE FUNCTION "assert_sale_consistent"(s_id text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  header RECORD;
  item_count int;
  item_total numeric;
  cost_total numeric;
  movement_count int;
  unmatched int;
BEGIN
  SELECT "itemCount", "totalAmount", "totalCost" INTO header FROM "Sale" WHERE "id" = s_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT COUNT(*), COALESCE(SUM("lineTotal"), 0), COALESCE(SUM("costTotal"), 0)
    INTO item_count, item_total, cost_total
    FROM "SaleItem" WHERE "saleId" = s_id;
  SELECT COUNT(*) INTO movement_count FROM "StockMovement" WHERE "saleId" = s_id;
  SELECT COUNT(*) INTO unmatched
    FROM "SaleItem" i
   WHERE i."saleId" = s_id
     AND NOT EXISTS (SELECT 1 FROM "StockMovement" m
                      WHERE m."saleId" = s_id
                        AND m."productId" = i."productId"
                        AND m."quantityChange" = -i."quantity");
  IF item_count <> header."itemCount" OR item_total <> header."totalAmount"
     OR cost_total <> header."totalCost"
     OR movement_count <> item_count OR unmatched <> 0 THEN
    RAISE EXCEPTION 'Sale % is inconsistent with its items or stock movements', s_id
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
END;
$$;

CREATE FUNCTION "sale_consistency_trigger"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'Sale' THEN
    PERFORM "assert_sale_consistent"(NEW."id");
  ELSE
    PERFORM "assert_sale_consistent"(NEW."saleId");
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "Sale_consistent" AFTER INSERT ON "Sale"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION "sale_consistency_trigger"();
CREATE CONSTRAINT TRIGGER "SaleItem_consistent" AFTER INSERT ON "SaleItem"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION "sale_consistency_trigger"();
CREATE CONSTRAINT TRIGGER "StockMovement_sale_consistent" AFTER INSERT ON "StockMovement"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."saleId" IS NOT NULL)
  EXECUTE FUNCTION "sale_consistency_trigger"();
