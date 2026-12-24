-- CreateEnum
CREATE TYPE "discount_target" AS ENUM ('LINE', 'ORDER');

-- CreateEnum
CREATE TYPE "value_kind" AS ENUM ('PERCENT', 'AMOUNT');

-- CreateEnum
CREATE TYPE "sales_order_status" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'PARTLY_DELIVERED', 'DELIVERED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "collection_status" AS ENUM ('CLAIMED', 'PENDING_CLEARANCE', 'POSTED', 'BOUNCED', 'REVERSED', 'REJECTED');

-- CreateEnum
CREATE TYPE "credit_source" AS ENUM ('OPENING', 'PAYMENT', 'CREDIT_NOTE', 'COMMISSION');

-- CreateEnum
CREATE TYPE "credit_target" AS ENUM ('OPENING', 'INVOICE', 'REFUND', 'COMMISSION');

-- CreateEnum
CREATE TYPE "commission_period" AS ENUM ('INVOICE', 'MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "commission_basis" AS ENUM ('NET_SALES', 'COLLECTED');

-- CreateEnum
CREATE TYPE "commission_status" AS ENUM ('ACCRUED', 'REVIEWED', 'APPROVED', 'CREDITED', 'PAID', 'REVERSED');

-- CreateTable
CREATE TABLE "sales_settings" (
    "company_id" UUID NOT NULL,
    "vat_enabled" BOOLEAN NOT NULL DEFAULT false,
    "prices_include_vat" BOOLEAN NOT NULL DEFAULT false,
    "discount_enabled" BOOLEAN NOT NULL DEFAULT false,
    "max_discount" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "commission_enabled" BOOLEAN NOT NULL DEFAULT false,
    "block_overdue" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_settings_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "tax_rates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hs_code" TEXT,
    "rate" DECIMAL(5,2) NOT NULL,
    "effective_from" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discount_rules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "target" "discount_target" NOT NULL,
    "kind" "value_kind" NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "item_id" UUID,
    "category_id" UUID,
    "dealer_id" UUID,
    "min_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "max_amount" DECIMAL(18,2),
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "priority" SMALLINT NOT NULL DEFAULT 100,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "discount_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "dealer_id" UUID NOT NULL,
    "sales_executive_id" UUID,
    "date" DATE NOT NULL,
    "delivery_date" DATE,
    "delivery_address" TEXT,
    "payment_days" INTEGER NOT NULL,
    "note" TEXT,
    "status" "sales_order_status" NOT NULL DEFAULT 'DRAFT',
    "prices_include_vat" BOOLEAN NOT NULL DEFAULT false,
    "order_discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "transport_charge" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "over_discounted" BOOLEAN NOT NULL DEFAULT false,
    "gross_amount" DECIMAL(18,2) NOT NULL,
    "discount_amount" DECIMAL(18,2) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL,
    "tax_amount" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "override_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "item_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "factor" DECIMAL(18,6) NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "list_price" DECIMAL(18,2) NOT NULL,
    "unit_price" DECIMAL(18,2) NOT NULL,
    "manual_discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL,
    "discount_amount" DECIMAL(18,2) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL,
    "tax_code" TEXT,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "sales_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deliveries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "driver" TEXT,
    "vehicle" TEXT,
    "contact" TEXT,
    "note" TEXT,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "order_line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "delivery_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "delivery_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "dealer_id" UUID NOT NULL,
    "sales_executive_id" UUID,
    "date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "dealer_name" TEXT NOT NULL,
    "dealer_address" TEXT,
    "dealer_bin" TEXT,
    "delivery_address" TEXT,
    "prices_include_vat" BOOLEAN NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL,
    "discount_amount" DECIMAL(18,2) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL,
    "tax_amount" DECIMAL(18,2) NOT NULL,
    "transport_charge" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "cost_amount" DECIMAL(18,2) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "item_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit_name" TEXT NOT NULL,
    "factor" DECIMAL(18,6) NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_price" DECIMAL(18,2) NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL,
    "discount_amount" DECIMAL(18,2) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL,
    "tax_code" TEXT,
    "tax_rate" DECIMAL(5,2) NOT NULL,
    "tax_amount" DECIMAL(18,2) NOT NULL,
    "cost_amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_returns" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "invoice_id" UUID NOT NULL,
    "dealer_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_return_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "invoice_line_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "good" DECIMAL(18,4) NOT NULL,
    "damaged" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "sales_return_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "dealer_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "payment_method" NOT NULL,
    "account_id" UUID NOT NULL,
    "reference" TEXT,
    "cheque_date" DATE,
    "bank_name" TEXT,
    "collector_id" UUID,
    "note" TEXT,
    "status" "collection_status" NOT NULL DEFAULT 'CLAIMED',
    "posted_on" DATE,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dealer_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_refunds" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "dealer_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "payment_method" NOT NULL,
    "account_id" UUID NOT NULL,
    "reference" TEXT,
    "reason" TEXT NOT NULL,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dealer_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_allocations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "dealer_id" UUID NOT NULL,
    "source" "credit_source" NOT NULL,
    "source_id" UUID NOT NULL,
    "target" "credit_target" NOT NULL,
    "target_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(3),

    CONSTRAINT "dealer_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dealer_id" UUID,
    "period" "commission_period" NOT NULL,
    "basis" "commission_basis" NOT NULL,
    "kind" "value_kind" NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "min_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commissions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "rule_id" UUID NOT NULL,
    "dealer_id" UUID NOT NULL,
    "source_key" TEXT NOT NULL,
    "round" SMALLINT NOT NULL DEFAULT 1,
    "source_label" TEXT,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "basis_amount" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" "commission_status" NOT NULL DEFAULT 'ACCRUED',
    "account_id" UUID,
    "settled_on" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "commissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_ups" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "dealer_id" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "next_date" DATE,
    "assigned_to" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "done_at" TIMESTAMPTZ(3),

    CONSTRAINT "follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tax_rates_company_id_code_effective_from_key" ON "tax_rates"("company_id", "code", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "discount_rules_company_id_id_key" ON "discount_rules"("company_id", "id");

-- CreateIndex
CREATE INDEX "sales_orders_company_id_dealer_id_status_idx" ON "sales_orders"("company_id", "dealer_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_company_id_id_key" ON "sales_orders"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_company_id_number_key" ON "sales_orders"("company_id", "number");

-- CreateIndex
CREATE INDEX "sales_order_lines_company_id_order_id_idx" ON "sales_order_lines"("company_id", "order_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_order_lines_company_id_id_key" ON "sales_order_lines"("company_id", "id");

-- CreateIndex
CREATE INDEX "deliveries_company_id_order_id_idx" ON "deliveries"("company_id", "order_id");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_company_id_id_key" ON "deliveries"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_company_id_number_key" ON "deliveries"("company_id", "number");

-- CreateIndex
CREATE INDEX "delivery_lines_company_id_order_line_id_idx" ON "delivery_lines"("company_id", "order_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_lines_company_id_delivery_id_order_line_id_key" ON "delivery_lines"("company_id", "delivery_id", "order_line_id");

-- CreateIndex
CREATE INDEX "invoices_company_id_dealer_id_date_idx" ON "invoices"("company_id", "dealer_id", "date");

-- CreateIndex
CREATE INDEX "invoices_company_id_order_id_idx" ON "invoices"("company_id", "order_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_company_id_id_key" ON "invoices"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_company_id_number_key" ON "invoices"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_company_id_delivery_id_key" ON "invoices"("company_id", "delivery_id");

-- CreateIndex
CREATE INDEX "invoice_lines_company_id_invoice_id_idx" ON "invoice_lines"("company_id", "invoice_id");

-- CreateIndex
CREATE INDEX "invoice_lines_company_id_item_id_idx" ON "invoice_lines"("company_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_lines_company_id_id_key" ON "invoice_lines"("company_id", "id");

-- CreateIndex
CREATE INDEX "sales_returns_company_id_invoice_id_idx" ON "sales_returns"("company_id", "invoice_id");

-- CreateIndex
CREATE INDEX "sales_returns_company_id_dealer_id_date_idx" ON "sales_returns"("company_id", "dealer_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "sales_returns_company_id_id_key" ON "sales_returns"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_returns_company_id_number_key" ON "sales_returns"("company_id", "number");

-- CreateIndex
CREATE INDEX "sales_return_lines_company_id_invoice_line_id_idx" ON "sales_return_lines"("company_id", "invoice_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_return_lines_company_id_return_id_invoice_line_id_key" ON "sales_return_lines"("company_id", "return_id", "invoice_line_id");

-- CreateIndex
CREATE INDEX "dealer_payments_company_id_dealer_id_idx" ON "dealer_payments"("company_id", "dealer_id");

-- CreateIndex
CREATE INDEX "dealer_payments_company_id_status_idx" ON "dealer_payments"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_payments_company_id_id_key" ON "dealer_payments"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_payments_company_id_number_key" ON "dealer_payments"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_refunds_company_id_id_key" ON "dealer_refunds"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_refunds_company_id_number_key" ON "dealer_refunds"("company_id", "number");

-- CreateIndex
CREATE INDEX "dealer_allocations_company_id_dealer_id_idx" ON "dealer_allocations"("company_id", "dealer_id");

-- CreateIndex
CREATE INDEX "dealer_allocations_company_id_target_target_id_idx" ON "dealer_allocations"("company_id", "target", "target_id");

-- CreateIndex
CREATE INDEX "dealer_allocations_company_id_source_source_id_idx" ON "dealer_allocations"("company_id", "source", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "commission_rules_company_id_id_key" ON "commission_rules"("company_id", "id");

-- CreateIndex
CREATE INDEX "commissions_company_id_dealer_id_idx" ON "commissions"("company_id", "dealer_id");

-- CreateIndex
CREATE UNIQUE INDEX "commissions_company_id_id_key" ON "commissions"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "commissions_company_id_number_key" ON "commissions"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "commissions_company_id_rule_id_dealer_id_source_key_round_key" ON "commissions"("company_id", "rule_id", "dealer_id", "source_key", "round");

-- CreateIndex
CREATE INDEX "follow_ups_company_id_dealer_id_idx" ON "follow_ups"("company_id", "dealer_id");

-- CreateIndex
CREATE INDEX "follow_ups_company_id_next_date_idx" ON "follow_ups"("company_id", "next_date");

-- AddForeignKey
ALTER TABLE "sales_settings" ADD CONSTRAINT "sales_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_rules" ADD CONSTRAINT "discount_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_rules" ADD CONSTRAINT "discount_rules_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_rules" ADD CONSTRAINT "discount_rules_company_id_category_id_fkey" FOREIGN KEY ("company_id", "category_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_rules" ADD CONSTRAINT "discount_rules_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_company_id_sales_executive_id_fkey" FOREIGN KEY ("company_id", "sales_executive_id") REFERENCES "memberships"("company_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "sales_orders"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_company_id_unit_id_fkey" FOREIGN KEY ("company_id", "unit_id") REFERENCES "master_values"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "sales_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_company_id_delivery_id_fkey" FOREIGN KEY ("company_id", "delivery_id") REFERENCES "deliveries"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_company_id_order_line_id_fkey" FOREIGN KEY ("company_id", "order_line_id") REFERENCES "sales_order_lines"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_delivery_id_fkey" FOREIGN KEY ("company_id", "delivery_id") REFERENCES "deliveries"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_order_id_fkey" FOREIGN KEY ("company_id", "order_id") REFERENCES "sales_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_company_id_invoice_id_fkey" FOREIGN KEY ("company_id", "invoice_id") REFERENCES "invoices"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_company_id_invoice_id_fkey" FOREIGN KEY ("company_id", "invoice_id") REFERENCES "invoices"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_return_lines" ADD CONSTRAINT "sales_return_lines_company_id_return_id_fkey" FOREIGN KEY ("company_id", "return_id") REFERENCES "sales_returns"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_return_lines" ADD CONSTRAINT "sales_return_lines_company_id_invoice_line_id_fkey" FOREIGN KEY ("company_id", "invoice_line_id") REFERENCES "invoice_lines"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_return_lines" ADD CONSTRAINT "sales_return_lines_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "items"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_payments" ADD CONSTRAINT "dealer_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_payments" ADD CONSTRAINT "dealer_payments_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_payments" ADD CONSTRAINT "dealer_payments_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_payments" ADD CONSTRAINT "dealer_payments_company_id_collector_id_fkey" FOREIGN KEY ("company_id", "collector_id") REFERENCES "memberships"("company_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_refunds" ADD CONSTRAINT "dealer_refunds_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_refunds" ADD CONSTRAINT "dealer_refunds_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_refunds" ADD CONSTRAINT "dealer_refunds_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_allocations" ADD CONSTRAINT "dealer_allocations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_allocations" ADD CONSTRAINT "dealer_allocations_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_company_id_rule_id_fkey" FOREIGN KEY ("company_id", "rule_id") REFERENCES "commission_rules"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_company_id_dealer_id_fkey" FOREIGN KEY ("company_id", "dealer_id") REFERENCES "dealers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_company_id_assigned_to_fkey" FOREIGN KEY ("company_id", "assigned_to") REFERENCES "memberships"("company_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE; 

-- Everything below cannot be described in the Prisma schema.

ALTER TABLE "sales_settings" ADD CONSTRAINT "sales_settings_check" CHECK ("max_discount" BETWEEN 0 AND 100);
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_check" CHECK ("rate" BETWEEN 0 AND 100);
ALTER TABLE "discount_rules" ADD CONSTRAINT "discount_rules_check"
  CHECK ("value" > 0 AND ("kind" = 'AMOUNT' OR "value" <= 100) AND "min_amount" >= 0 AND "max_amount" > 0
    AND "ends_on" >= "starts_on");
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_check"
  CHECK ("value" > 0 AND ("kind" = 'AMOUNT' OR "value" <= 100) AND "min_amount" >= 0 AND "ends_on" >= "starts_on");
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_check"
  CHECK ("payment_days" >= 0 AND "transport_charge" >= 0 AND "discount_amount" >= 0 AND "net_amount" >= 0
    AND "tax_amount" >= 0 AND "total" = "net_amount" + "tax_amount" + "transport_charge");
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_check"
  CHECK ("factor" > 0 AND "quantity" > 0 AND "unit_price" >= 0 AND "discount_amount" BETWEEN 0 AND "gross_amount"
    AND "net_amount" >= 0 AND "tax_amount" >= 0);
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_check" CHECK ("quantity" > 0);
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_check"
  CHECK ("due_date" >= "date" AND "net_amount" >= 0 AND "tax_amount" >= 0 AND "cost_amount" >= 0
    AND "total" = "net_amount" + "tax_amount" + "transport_charge");
ALTER TABLE "sales_return_lines" ADD CONSTRAINT "sales_return_lines_check"
  CHECK ("good" >= 0 AND "damaged" >= 0 AND "good" + "damaged" > 0);
ALTER TABLE "dealer_payments" ADD CONSTRAINT "dealer_payments_check" CHECK ("amount" > 0);
ALTER TABLE "dealer_refunds" ADD CONSTRAINT "dealer_refunds_check" CHECK ("amount" > 0);
ALTER TABLE "dealer_allocations" ADD CONSTRAINT "dealer_allocations_check" CHECK ("amount" > 0);

-- An invoice is never changed or removed. A return makes a credit note.
CREATE TRIGGER "invoices_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "invoices"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_posted_change"();
CREATE TRIGGER "invoice_lines_append_only" BEFORE UPDATE OR DELETE OR TRUNCATE ON "invoice_lines"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_posted_change"();

CREATE TRIGGER "deliveries_protect" BEFORE UPDATE OR DELETE ON "deliveries"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "sales_returns_protect" BEFORE UPDATE OR DELETE ON "sales_returns"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "dealer_refunds_protect" BEFORE UPDATE OR DELETE ON "dealer_refunds"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();

-- From approval on only the status of an order moves.
CREATE FUNCTION "protect_approved_order"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('DRAFT', 'PENDING') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' OR NEW.status IN ('DRAFT', 'PENDING')
    OR to_jsonb(OLD) - 'status' - 'updated_at' IS DISTINCT FROM to_jsonb(NEW) - 'status' - 'updated_at' THEN
    RAISE EXCEPTION 'an approved order cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "sales_orders_protect" BEFORE UPDATE OR DELETE ON "sales_orders"
  FOR EACH ROW EXECUTE FUNCTION "protect_approved_order"();

-- A payment that accounts has checked keeps its amount. It can still bounce or be reversed.
CREATE FUNCTION "protect_dealer_payment"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'CLAIMED' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' OR OLD.status IN ('BOUNCED', 'REVERSED', 'REJECTED')
    OR (OLD.status = 'POSTED' AND NEW.status NOT IN ('BOUNCED', 'REVERSED'))
    OR to_jsonb(OLD) - 'status' - 'updated_at' - 'posted_on'
      IS DISTINCT FROM to_jsonb(NEW) - 'status' - 'updated_at' - 'posted_on' THEN
    RAISE EXCEPTION 'a checked payment cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "dealer_payments_protect" BEFORE UPDATE OR DELETE ON "dealer_payments"
  FOR EACH ROW EXECUTE FUNCTION "protect_dealer_payment"();

-- A commission keeps its amount. Only its status moves, and a reversed one stays reversed.
CREATE FUNCTION "protect_commission"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status = 'REVERSED'
    OR to_jsonb(OLD) - 'status' - 'updated_at' - 'account_id' - 'settled_on'
      IS DISTINCT FROM to_jsonb(NEW) - 'status' - 'updated_at' - 'account_id' - 'settled_on' THEN
    RAISE EXCEPTION 'a commission cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "commissions_protect" BEFORE UPDATE OR DELETE ON "commissions"
  FOR EACH ROW EXECUTE FUNCTION "protect_commission"();

-- An allocation can only be made void.
CREATE FUNCTION "protect_dealer_allocation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.voided_at IS NOT NULL
    OR to_jsonb(OLD) - 'voided_at' IS DISTINCT FROM to_jsonb(NEW) - 'voided_at' THEN
    RAISE EXCEPTION 'an allocation cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "dealer_allocations_protect" BEFORE UPDATE OR DELETE ON "dealer_allocations"
  FOR EACH ROW EXECUTE FUNCTION "protect_dealer_allocation"();

-- Everything a dealer has to pay, and how much of it is still open.
CREATE VIEW "dealer_debts" WITH (security_invoker = true) AS
SELECT d.*, d.total - COALESCE((
    SELECT SUM(a.amount) FROM "dealer_allocations" a
    WHERE a.company_id = d.company_id AND a.target = d.target AND a.target_id = d.target_id AND a.voided_at IS NULL
  ), 0) AS open
FROM (
  SELECT company_id, dealer_id, 'INVOICE'::"credit_target" AS target, id AS target_id, number, date, due_date, total
  FROM "invoices"
  UNION ALL
  SELECT company_id, dealer_id, 'COMMISSION', id, number, settled_on, settled_on, -amount
  FROM "commissions" WHERE status = 'CREDITED' AND amount < 0
  UNION ALL
  SELECT l.company_id, l.dealer_id, 'OPENING', l.dealer_id, NULL, e.date, e.date + p.credit_days, l.debit
  FROM "journal_entries" e
  JOIN "journal_lines" l ON l.company_id = e.company_id AND l.entry_id = e.id
  JOIN "dealers" p ON p.company_id = l.company_id AND p.id = l.dealer_id
  WHERE e.source_type = 'dealer' AND e.event LIKE 'opening:%' AND e.reversal_of_id IS NULL AND l.debit > 0
    AND NOT EXISTS (SELECT 1 FROM "journal_entries" r WHERE r.company_id = e.company_id AND r.reversal_of_id = e.id)
) d;

-- Everything a dealer has paid or been credited, and how much of it is not used yet.
CREATE VIEW "dealer_credits" WITH (security_invoker = true) AS
SELECT c.*, c.total - COALESCE((
    SELECT SUM(a.amount) FROM "dealer_allocations" a
    WHERE a.company_id = c.company_id AND a.source = c.source AND a.source_id = c.source_id AND a.voided_at IS NULL
  ), 0) AS open
FROM (
  SELECT company_id, dealer_id, 'PAYMENT'::"credit_source" AS source, id AS source_id, number, posted_on AS date, amount AS total
  FROM "dealer_payments" WHERE status = 'POSTED'
  UNION ALL
  SELECT company_id, dealer_id, 'CREDIT_NOTE', id, number, date, total
  FROM "sales_returns" WHERE status = 'POSTED'
  UNION ALL
  SELECT company_id, dealer_id, 'COMMISSION', id, number, settled_on, amount
  FROM "commissions" WHERE status = 'CREDITED' AND amount > 0
  UNION ALL
  SELECT l.company_id, l.dealer_id, 'OPENING', l.dealer_id, NULL, e.date, l.credit
  FROM "journal_entries" e
  JOIN "journal_lines" l ON l.company_id = e.company_id AND l.entry_id = e.id
  WHERE e.source_type = 'dealer' AND e.event LIKE 'opening:%' AND e.reversal_of_id IS NULL
    AND l.dealer_id IS NOT NULL AND l.credit > 0
    AND NOT EXISTS (SELECT 1 FROM "journal_entries" r WHERE r.company_id = e.company_id AND r.reversal_of_id = e.id)
) c;
