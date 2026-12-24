-- CreateEnum
CREATE TYPE "item_type" AS ENUM ('RAW_MATERIAL', 'PACKAGING', 'FINISHED_GOOD', 'TRADING_GOOD');

-- CreateEnum
CREATE TYPE "price_kind" AS ENUM ('COST', 'DEALER', 'MRP');

-- CreateEnum
CREATE TYPE "credit_mode" AS ENUM ('LIMITED', 'CASH_ONLY', 'UNLIMITED');

-- CreateEnum
CREATE TYPE "account_type" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');

-- AlterEnum


ALTER TYPE "master_kind" ADD VALUE 'PRICE_LIST';
ALTER TYPE "master_kind" ADD VALUE 'DEPARTMENT';
ALTER TYPE "master_kind" ADD VALUE 'DESIGNATION';

-- AlterTable
ALTER TABLE "company_profiles" ADD COLUMN     "books_closed_through" DATE;

-- AlterTable
ALTER TABLE "roles" ADD COLUMN     "assigned_only" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "membership_territories" (
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "territory_id" UUID NOT NULL,

    CONSTRAINT "membership_territories_pkey" PRIMARY KEY ("company_id","user_id","territory_id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "item_type" NOT NULL,
    "category_id" UUID,
    "brand_id" UUID,
    "size_id" UUID,
    "shade_id" UUID,
    "unit_id" UUID NOT NULL,
    "default_cost" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "dealer_price" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "mrp" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "min_stock" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "tax_code" TEXT,
    "image_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_units" (
    "company_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "factor" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "item_units_pkey" PRIMARY KEY ("company_id","item_id","unit_id")
);

-- CreateTable
CREATE TABLE "item_list_prices" (
    "company_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "list_id" UUID NOT NULL,
    "price" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "item_list_prices_pkey" PRIMARY KEY ("company_id","item_id","list_id")
);

-- CreateTable
CREATE TABLE "item_prices" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "kind" "price_kind" NOT NULL,
    "price" DECIMAL(18,6) NOT NULL,
    "changed_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "item_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_person" TEXT,
    "mobile" TEXT,
    "email" TEXT,
    "billing_address" TEXT,
    "delivery_address" TEXT,
    "division" TEXT,
    "district" TEXT,
    "area" TEXT,
    "territory_id" UUID,
    "bin" TEXT,
    "tin" TEXT,
    "sales_executive_id" UUID,
    "price_list_id" UUID,
    "credit_mode" "credit_mode" NOT NULL DEFAULT 'LIMITED',
    "credit_limit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit_days" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dealers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_person" TEXT,
    "mobile" TEXT,
    "email" TEXT,
    "address" TEXT,
    "bin" TEXT,
    "payment_days" INTEGER NOT NULL DEFAULT 0,
    "bank_details" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "designation_id" UUID,
    "department_id" UUID,
    "mobile" TEXT,
    "email" TEXT,
    "address" TEXT,
    "joining_date" DATE,
    "photo_id" UUID,
    "user_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "account_type" NOT NULL,
    "system_key" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "description" TEXT,
    "reversal_of_id" UUID,
    "reason" TEXT,
    "posted_by" UUID NOT NULL,
    "posted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dealer_id" UUID,
    "supplier_id" UUID,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "reversal_of_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "company_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "reserved" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "last_movement" DATE NOT NULL,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("company_id","item_id","location_id")
);

-- CreateIndex
CREATE INDEX "items_company_id_type_is_active_idx" ON "items"("company_id", "type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "items_company_id_id_key" ON "items"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "items_company_id_image_id_key" ON "items"("company_id", "image_id");

-- CreateIndex
CREATE INDEX "item_prices_company_id_item_id_created_at_idx" ON "item_prices"("company_id", "item_id", "created_at");

-- CreateIndex
CREATE INDEX "dealers_company_id_sales_executive_id_idx" ON "dealers"("company_id", "sales_executive_id");

-- CreateIndex
CREATE INDEX "dealers_company_id_territory_id_idx" ON "dealers"("company_id", "territory_id");

-- CreateIndex
CREATE UNIQUE INDEX "dealers_company_id_id_key" ON "dealers"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_company_id_id_key" ON "suppliers"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_id_key" ON "employees"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_photo_id_key" ON "employees"("company_id", "photo_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_user_id_key" ON "employees"("company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_company_id_id_key" ON "accounts"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_company_id_code_key" ON "accounts"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_company_id_system_key_key" ON "accounts"("company_id", "system_key");

-- CreateIndex
CREATE INDEX "journal_entries_company_id_date_idx" ON "journal_entries"("company_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_id_key" ON "journal_entries"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_number_key" ON "journal_entries"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_reversal_of_id_key" ON "journal_entries"("company_id", "reversal_of_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_source_type_source_id_event_key" ON "journal_entries"("company_id", "source_type", "source_id", "event");

-- CreateIndex
CREATE INDEX "journal_lines_company_id_entry_id_idx" ON "journal_lines"("company_id", "entry_id");

-- CreateIndex
CREATE INDEX "journal_lines_company_id_account_id_idx" ON "journal_lines"("company_id", "account_id");

-- CreateIndex
CREATE INDEX "journal_lines_company_id_dealer_id_idx" ON "journal_lines"("company_id", "dealer_id");

-- CreateIndex
CREATE INDEX "journal_lines_company_id_supplier_id_idx" ON "journal_lines"("company_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "locations_company_id_id_key" ON "locations"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "locations_company_id_name_key" ON "locations"("company_id", "name");

-- CreateIndex
CREATE INDEX "stock_movements_company_id_item_id_date_idx" ON "stock_movements"("company_id", "item_id", "date");

-- CreateIndex
CREATE INDEX "stock_movements_company_id_source_type_source_id_idx" ON "stock_movements"("company_id", "source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_company_id_id_key" ON "stock_movements"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_company_id_reversal_of_id_key" ON "stock_movements"("company_id", "reversal_of_id");

-- AddForeignKey
ALTER TABLE "membership_territories" ADD CONSTRAINT "membership_territories_company_id_user_id_fkey" FOREIGN KEY ("company_id", "user_id") REFERENCES "memberships"("company_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_territories" ADD CONSTRAINT "membership_territories_company_id_territory_id_fkey" FOREIGN KEY ("company_id", "territory_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_company_id_category_id_fkey" FOREIGN KEY ("company_id", "category_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_company_id_brand_id_fkey" FOREIGN KEY ("company_id", "brand_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_company_id_size_id_fkey" FOREIGN KEY ("company_id", "size_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_company_id_shade_id_fkey" FOREIGN KEY ("company_id", "shade_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_company_id_unit_id_fkey" FOREIGN KEY ("company_id", "unit_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_company_id_image_id_fkey" FOREIGN KEY ("company_id", "image_id") REFERENCES "files"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_units" ADD CONSTRAINT "item_units_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_units" ADD CONSTRAINT "item_units_company_id_unit_id_fkey" FOREIGN KEY ("company_id", "unit_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_list_prices" ADD CONSTRAINT "item_list_prices_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_list_prices" ADD CONSTRAINT "item_list_prices_company_id_list_id_fkey" FOREIGN KEY ("company_id", "list_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_prices" ADD CONSTRAINT "item_prices_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_prices" ADD CONSTRAINT "item_prices_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealers" ADD CONSTRAINT "dealers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealers" ADD CONSTRAINT "dealers_company_id_territory_id_fkey" FOREIGN KEY ("company_id", "territory_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealers" ADD CONSTRAINT "dealers_company_id_price_list_id_fkey" FOREIGN KEY ("company_id", "price_list_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealers" ADD CONSTRAINT "dealers_company_id_sales_executive_id_fkey" FOREIGN KEY ("company_id", "sales_executive_id") REFERENCES "memberships"("company_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_designation_id_fkey" FOREIGN KEY ("company_id", "designation_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_department_id_fkey" FOREIGN KEY ("company_id", "department_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_photo_id_fkey" FOREIGN KEY ("company_id", "photo_id") REFERENCES "files"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_user_id_fkey" FOREIGN KEY ("company_id", "user_id") REFERENCES "memberships"("company_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_posted_by_fkey" FOREIGN KEY ("posted_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_company_id_reversal_of_id_fkey" FOREIGN KEY ("company_id", "reversal_of_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_company_id_entry_id_fkey" FOREIGN KEY ("company_id", "entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_company_id_supplier_id_fkey" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "suppliers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_company_id_location_id_fkey" FOREIGN KEY ("company_id", "location_id") REFERENCES "locations"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_company_id_reversal_of_id_fkey" FOREIGN KEY ("company_id", "reversal_of_id") REFERENCES "stock_movements"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_company_id_location_id_fkey" FOREIGN KEY ("company_id", "location_id") REFERENCES "locations"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE; 

-- Everything below cannot be described in the Prisma schema.

-- Codes are the same in any letter case.
CREATE UNIQUE INDEX "items_company_id_sku_key" ON "items"("company_id", lower("sku"));
CREATE UNIQUE INDEX "dealers_company_id_code_key" ON "dealers"("company_id", lower("code"));
CREATE UNIQUE INDEX "suppliers_company_id_code_key" ON "suppliers"("company_id", lower("code"));
CREATE UNIQUE INDEX "employees_company_id_code_key" ON "employees"("company_id", lower("code"));

ALTER TABLE "items" ADD CONSTRAINT "items_prices_check"
  CHECK ("default_cost" >= 0 AND "dealer_price" >= 0 AND "mrp" >= 0 AND "min_stock" >= 0);
ALTER TABLE "item_units" ADD CONSTRAINT "item_units_factor_check" CHECK ("factor" > 0);
ALTER TABLE "item_list_prices" ADD CONSTRAINT "item_list_prices_price_check" CHECK ("price" >= 0);
ALTER TABLE "dealers" ADD CONSTRAINT "dealers_credit_check" CHECK ("credit_limit" >= 0 AND "credit_days" >= 0);
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_payment_days_check" CHECK ("payment_days" >= 0);

-- One side of a line has an amount, the other is zero.
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_one_side_check"
  CHECK ("debit" >= 0 AND "credit" >= 0 AND ("debit" = 0) <> ("credit" = 0));

-- The last guard against negative stock and over-reservation, whatever the code does.
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_check"
  CHECK ("reserved" >= 0 AND "reserved" <= "quantity" AND "value" >= 0 AND ("quantity" > 0 OR "value" = 0));

-- Posted records are never changed or removed.
CREATE FUNCTION "reject_posted_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append only', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER "journal_entries_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "journal_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "journal_lines_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "journal_lines"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "stock_movements_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "stock_movements"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_posted_change"();

-- Checked at the end of the transaction, when all lines are there.
CREATE FUNCTION "check_journal_balance"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entry UUID := CASE TG_TABLE_NAME WHEN 'journal_entries' THEN NEW.id ELSE (to_jsonb(NEW) ->> 'entry_id')::uuid END;
  difference NUMERIC;
BEGIN
  SELECT sum(debit) - sum(credit) INTO difference FROM erp.journal_lines WHERE entry_id = entry;
  IF difference IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'journal entry % does not balance', entry;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "journal_entries_balance" AFTER INSERT ON "journal_entries"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "check_journal_balance"();
CREATE CONSTRAINT TRIGGER "journal_lines_balance" AFTER INSERT ON "journal_lines"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "check_journal_balance"();

-- Sales executives see their own dealers only, as the SRD asks.
UPDATE "roles" SET "assigned_only" = true WHERE "system_key" = 'sales';
