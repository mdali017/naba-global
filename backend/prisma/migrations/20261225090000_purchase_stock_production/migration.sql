-- CreateEnum
CREATE TYPE "money_kind" AS ENUM ('CASH', 'BANK', 'MOBILE');

-- CreateEnum
CREATE TYPE "purchase_order_status" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'PARTLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "document_status" AS ENUM ('DRAFT', 'PENDING', 'POSTED', 'REVERSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('CASH', 'BANK', 'CHEQUE', 'MOBILE');

-- CreateEnum
CREATE TYPE "adjustment_type" AS ENUM ('OPENING', 'COUNT', 'WRITE_OFF');

-- AlterTable
ALTER TABLE "accounts" ADD COLUMN     "money_kind" "money_kind";

-- AlterTable
ALTER TABLE "journal_entries" ADD COLUMN     "source_number" TEXT;

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "source_number" TEXT;

-- CreateTable
CREATE TABLE "attachments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "expected_date" DATE,
    "status" "purchase_order_status" NOT NULL DEFAULT 'DRAFT',
    "landed_cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "item_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "factor" DECIMAL(18,6) NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_cost" DECIMAL(18,6) NOT NULL,
    "discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "challan_number" TEXT,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "bill_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "order_line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "accepted" DECIMAL(18,4) NOT NULL,
    "damaged" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rejected" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_bills" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL,
    "tax_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "supplier_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "payment_method" NOT NULL,
    "account_id" UUID NOT NULL,
    "reference" TEXT,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_allocations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "bill_id" UUID,
    "amount" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_returns" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "receipt_id" UUID NOT NULL,
    "bill_id" UUID,
    "date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_return_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "receipt_line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "purchase_return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "type" "adjustment_type" NOT NULL,
    "date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustment_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "adjustment_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "system_quantity" DECIMAL(18,4),
    "unit_cost" DECIMAL(18,6),
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "stock_adjustment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "productions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "operator" TEXT,
    "output_item_id" UUID NOT NULL,
    "planned_quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "good_quantity" DECIMAL(18,4) NOT NULL,
    "damaged_quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "labor_cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "overhead_cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "scrap_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "abnormal_loss" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "productions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "production_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "item_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "factor" DECIMAL(18,6) NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "wasted" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "production_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attachments_company_id_target_type_target_id_idx" ON "attachments"("company_id", "target_type", "target_id");

-- CreateIndex
CREATE UNIQUE INDEX "attachments_company_id_file_id_key" ON "attachments"("company_id", "file_id");

-- CreateIndex
CREATE INDEX "purchase_orders_company_id_status_idx" ON "purchase_orders"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_company_id_id_key" ON "purchase_orders"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_company_id_number_key" ON "purchase_orders"("company_id", "number");

-- CreateIndex
CREATE INDEX "purchase_order_lines_company_id_order_id_idx" ON "purchase_order_lines"("company_id", "order_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_lines_company_id_id_key" ON "purchase_order_lines"("company_id", "id");

-- CreateIndex
CREATE INDEX "goods_receipts_company_id_order_id_idx" ON "goods_receipts"("company_id", "order_id");

-- CreateIndex
CREATE INDEX "goods_receipts_company_id_bill_id_idx" ON "goods_receipts"("company_id", "bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_company_id_id_key" ON "goods_receipts"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_company_id_number_key" ON "goods_receipts"("company_id", "number");

-- CreateIndex
CREATE INDEX "goods_receipt_lines_company_id_order_line_id_idx" ON "goods_receipt_lines"("company_id", "order_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipt_lines_company_id_id_key" ON "goods_receipt_lines"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipt_lines_company_id_receipt_id_order_line_id_key" ON "goods_receipt_lines"("company_id", "receipt_id", "order_line_id");

-- CreateIndex
CREATE INDEX "supplier_bills_company_id_supplier_id_idx" ON "supplier_bills"("company_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_bills_company_id_id_key" ON "supplier_bills"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_bills_company_id_number_key" ON "supplier_bills"("company_id", "number");

-- CreateIndex
CREATE INDEX "supplier_payments_company_id_supplier_id_idx" ON "supplier_payments"("company_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_company_id_id_key" ON "supplier_payments"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_company_id_number_key" ON "supplier_payments"("company_id", "number");

-- CreateIndex
CREATE INDEX "supplier_allocations_company_id_payment_id_idx" ON "supplier_allocations"("company_id", "payment_id");

-- CreateIndex
CREATE INDEX "supplier_allocations_company_id_bill_id_idx" ON "supplier_allocations"("company_id", "bill_id");

-- CreateIndex
CREATE INDEX "purchase_returns_company_id_receipt_id_idx" ON "purchase_returns"("company_id", "receipt_id");

-- CreateIndex
CREATE INDEX "purchase_returns_company_id_bill_id_idx" ON "purchase_returns"("company_id", "bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_returns_company_id_id_key" ON "purchase_returns"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_returns_company_id_number_key" ON "purchase_returns"("company_id", "number");

-- CreateIndex
CREATE INDEX "purchase_return_lines_company_id_receipt_line_id_idx" ON "purchase_return_lines"("company_id", "receipt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_return_lines_company_id_return_id_receipt_line_id_key" ON "purchase_return_lines"("company_id", "return_id", "receipt_line_id");

-- CreateIndex
CREATE INDEX "stock_adjustments_company_id_status_idx" ON "stock_adjustments"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_company_id_id_key" ON "stock_adjustments"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_company_id_number_key" ON "stock_adjustments"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustment_lines_company_id_adjustment_id_item_id_key" ON "stock_adjustment_lines"("company_id", "adjustment_id", "item_id");

-- CreateIndex
CREATE INDEX "productions_company_id_status_idx" ON "productions"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "productions_company_id_id_key" ON "productions"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "productions_company_id_number_key" ON "productions"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "production_lines_company_id_production_id_item_id_key" ON "production_lines"("company_id", "production_id", "item_id");

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_company_id_file_id_fkey" FOREIGN KEY ("company_id", "file_id") REFERENCES "files"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_company_id_supplier_id_fkey" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "suppliers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "purchase_orders"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_company_id_unit_id_fkey" FOREIGN KEY ("company_id", "unit_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "purchase_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_company_id_bill_id_fkey" FOREIGN KEY ("company_id", "bill_id") REFERENCES "supplier_bills"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_company_id_receipt_id_fkey" FOREIGN KEY ("company_id", "receipt_id") REFERENCES "goods_receipts"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_company_id_order_line_id_fkey" FOREIGN KEY ("company_id", "order_line_id") REFERENCES "purchase_order_lines"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_company_id_supplier_id_fkey" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "suppliers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_company_id_supplier_id_fkey" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "suppliers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_allocations" ADD CONSTRAINT "supplier_allocations_company_id_payment_id_fkey" FOREIGN KEY ("company_id", "payment_id") REFERENCES "supplier_payments"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_allocations" ADD CONSTRAINT "supplier_allocations_company_id_bill_id_fkey" FOREIGN KEY ("company_id", "bill_id") REFERENCES "supplier_bills"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_company_id_receipt_id_fkey" FOREIGN KEY ("company_id", "receipt_id") REFERENCES "goods_receipts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_company_id_return_id_fkey" FOREIGN KEY ("company_id", "return_id") REFERENCES "purchase_returns"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_company_id_receipt_line_id_fkey" FOREIGN KEY ("company_id", "receipt_line_id") REFERENCES "goods_receipt_lines"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_company_id_adjustment_id_fkey" FOREIGN KEY ("company_id", "adjustment_id") REFERENCES "stock_adjustments"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productions" ADD CONSTRAINT "productions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "productions" ADD CONSTRAINT "productions_company_id_output_item_id_fkey" FOREIGN KEY ("company_id", "output_item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_lines" ADD CONSTRAINT "production_lines_company_id_production_id_fkey" FOREIGN KEY ("company_id", "production_id") REFERENCES "productions"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_lines" ADD CONSTRAINT "production_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_lines" ADD CONSTRAINT "production_lines_company_id_unit_id_fkey" FOREIGN KEY ("company_id", "unit_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE; 

-- Everything below cannot be described in the Prisma schema.

UPDATE "accounts" SET "money_kind" = 'CASH' WHERE "system_key" = 'cash';

-- A supplier's invoice can be entered once. A cancelled or reversed bill makes room for a new one.
CREATE UNIQUE INDEX "supplier_bills_invoice_key" ON "supplier_bills"("company_id", "supplier_id", lower("invoice_number"))
  WHERE "status" NOT IN ('CANCELLED', 'REVERSED');

ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_check" CHECK ("landed_cost" >= 0);
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_check"
  CHECK ("factor" > 0 AND "quantity" > 0 AND "unit_cost" >= 0 AND "discount" >= 0 AND "tax_rate" >= 0);
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_check"
  CHECK ("accepted" >= 0 AND "damaged" >= 0 AND "rejected" >= 0 AND "value" >= 0);
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_check"
  CHECK ("net_amount" >= 0 AND "tax_amount" >= 0 AND "due_date" >= "date");
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_check" CHECK ("amount" > 0);
ALTER TABLE "supplier_allocations" ADD CONSTRAINT "supplier_allocations_check" CHECK ("amount" > 0);
ALTER TABLE "purchase_return_lines" ADD CONSTRAINT "purchase_return_lines_check" CHECK ("quantity" > 0);
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_check" CHECK ("quantity" >= 0);
ALTER TABLE "productions" ADD CONSTRAINT "productions_check"
  CHECK ("good_quantity" > 0 AND "planned_quantity" >= 0 AND "damaged_quantity" >= 0 AND "labor_cost" >= 0
    AND "overhead_cost" >= 0 AND "scrap_value" >= 0 AND "abnormal_loss" >= 0 AND "total_cost" >= 0);
ALTER TABLE "production_lines" ADD CONSTRAINT "production_lines_check"
  CHECK ("factor" > 0 AND "quantity" > 0 AND "wasted" >= 0 AND "wasted" <= "quantity");

-- A posted document only ever becomes REVERSED. Its other columns stay as they were posted.
CREATE FUNCTION "protect_posted_document"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kept JSONB;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'a posted % cannot be deleted', TG_TABLE_NAME;
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status NOT IN ('POSTED', 'REVERSED') THEN
    RETURN NEW;
  END IF;
  -- The link from a receipt to its bill is made after posting.
  kept := to_jsonb(OLD) - 'status' - 'updated_at' - 'bill_id';
  IF OLD.status = 'REVERSED' OR NEW.status NOT IN ('POSTED', 'REVERSED')
    OR kept IS DISTINCT FROM to_jsonb(NEW) - 'status' - 'updated_at' - 'bill_id' THEN
    RAISE EXCEPTION 'a posted % cannot be changed', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "goods_receipts_protect" BEFORE UPDATE OR DELETE ON "goods_receipts"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "supplier_bills_protect" BEFORE UPDATE OR DELETE ON "supplier_bills"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "supplier_payments_protect" BEFORE UPDATE OR DELETE ON "supplier_payments"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "purchase_returns_protect" BEFORE UPDATE OR DELETE ON "purchase_returns"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "stock_adjustments_protect" BEFORE UPDATE OR DELETE ON "stock_adjustments"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "productions_protect" BEFORE UPDATE OR DELETE ON "productions"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
