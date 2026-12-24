-- CreateEnum
CREATE TYPE "voucher_type" AS ENUM ('EXPENSE', 'INCOME', 'TRANSFER', 'CAPITAL', 'DRAWING', 'LOAN', 'REPAYMENT', 'ASSET', 'OPENING', 'JOURNAL');

-- CreateEnum
CREATE TYPE "backup_status" AS ENUM ('RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "restore_status" AS ENUM ('PENDING', 'REJECTED', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "sales_return_lines" ADD COLUMN     "cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "tax_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "vouchers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "type" "voucher_type" NOT NULL,
    "date" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "status" "document_status" NOT NULL DEFAULT 'PENDING',
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voucher_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "voucher_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_matches" (
    "line_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "matched_by" UUID NOT NULL,
    "matched_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_matches_pkey" PRIMARY KEY ("line_id")
);

-- CreateTable
CREATE TABLE "salaries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "payable" DECIMAL(18,2) NOT NULL,
    "deduction" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "advance_used" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "status" "document_status" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "salary_id" UUID,
    "date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "payment_method" NOT NULL,
    "account_id" UUID NOT NULL,
    "reference" TEXT,
    "status" "document_status" NOT NULL DEFAULT 'POSTED',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salary_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backups" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "status" "backup_status" NOT NULL DEFAULT 'RUNNING',
    "created_by" UUID,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "size" INTEGER,
    "checksum" TEXT,
    "counts" JSONB,
    "removed_at" TIMESTAMPTZ(3),

    CONSTRAINT "backups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restore_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "backup_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "restore_status" NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "target_company_id" UUID,
    "result" JSONB,

    CONSTRAINT "restore_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vouchers_company_id_date_idx" ON "vouchers"("company_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_company_id_id_key" ON "vouchers"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_company_id_number_key" ON "vouchers"("company_id", "number");

-- CreateIndex
CREATE INDEX "voucher_lines_company_id_voucher_id_idx" ON "voucher_lines"("company_id", "voucher_id");

-- CreateIndex
CREATE INDEX "bank_matches_company_id_idx" ON "bank_matches"("company_id");

-- CreateIndex
CREATE INDEX "salaries_company_id_employee_id_idx" ON "salaries"("company_id", "employee_id");

-- CreateIndex
CREATE INDEX "salaries_company_id_month_idx" ON "salaries"("company_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "salaries_company_id_id_key" ON "salaries"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salaries_company_id_number_key" ON "salaries"("company_id", "number");

-- CreateIndex
CREATE INDEX "salary_payments_company_id_employee_id_idx" ON "salary_payments"("company_id", "employee_id");

-- CreateIndex
CREATE INDEX "salary_payments_company_id_salary_id_idx" ON "salary_payments"("company_id", "salary_id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_payments_company_id_id_key" ON "salary_payments"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_payments_company_id_number_key" ON "salary_payments"("company_id", "number");

-- CreateIndex
CREATE INDEX "backups_company_id_started_at_idx" ON "backups"("company_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "backups_company_id_id_key" ON "backups"("company_id", "id");

-- CreateIndex
CREATE INDEX "restore_requests_company_id_idx" ON "restore_requests"("company_id");

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_company_id_voucher_id_fkey" FOREIGN KEY ("company_id", "voucher_id") REFERENCES "vouchers"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_matches" ADD CONSTRAINT "bank_matches_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_matches" ADD CONSTRAINT "bank_matches_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "journal_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_company_id_employee_id_fkey" FOREIGN KEY ("company_id", "employee_id") REFERENCES "employees"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_company_id_employee_id_fkey" FOREIGN KEY ("company_id", "employee_id") REFERENCES "employees"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_company_id_salary_id_fkey" FOREIGN KEY ("company_id", "salary_id") REFERENCES "salaries"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backups" ADD CONSTRAINT "backups_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restore_requests" ADD CONSTRAINT "restore_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restore_requests" ADD CONSTRAINT "restore_requests_company_id_backup_id_fkey" FOREIGN KEY ("company_id", "backup_id") REFERENCES "backups"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE; 

-- Everything below cannot be described in the Prisma schema.

ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_check" CHECK ("amount" > 0);
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_check"
  CHECK ("debit" >= 0 AND "credit" >= 0 AND ("debit" = 0) <> ("credit" = 0));
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_check"
  CHECK ("payable" > 0 AND "deduction" >= 0 AND "advance_used" >= 0 AND "deduction" + "advance_used" <= "payable"
    AND EXTRACT(DAY FROM "month") = 1);
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_check" CHECK ("amount" > 0);

-- One salary per employee and month, unless the earlier one was undone.
CREATE UNIQUE INDEX "salaries_employee_month_key" ON "salaries"("company_id", "employee_id", "month")
  WHERE "status" IN ('DRAFT', 'PENDING', 'POSTED');

CREATE TRIGGER "vouchers_protect" BEFORE UPDATE OR DELETE ON "vouchers"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "salaries_protect" BEFORE UPDATE OR DELETE ON "salaries"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();
CREATE TRIGGER "salary_payments_protect" BEFORE UPDATE OR DELETE ON "salary_payments"
  FOR EACH ROW EXECUTE FUNCTION "protect_posted_document"();

-- Everything we still have to pay a supplier. A bill id is empty for the opening balance.
CREATE VIEW "supplier_debts" WITH (security_invoker = true) AS
SELECT d.*, d.total - COALESCE((
    SELECT SUM(a.amount) FROM "supplier_allocations" a
    JOIN "supplier_payments" p ON p.company_id = a.company_id AND p.id = a.payment_id
    WHERE a.company_id = d.company_id AND p.supplier_id = d.supplier_id AND p.status = 'POSTED'
      AND a.bill_id IS NOT DISTINCT FROM d.bill_id
  ), 0) - COALESCE((
    SELECT SUM(r.net_amount + r.tax_amount) FROM "purchase_returns" r
    WHERE r.company_id = d.company_id AND r.bill_id = d.bill_id AND r.status = 'POSTED'
  ), 0) AS open
FROM (
  SELECT company_id, supplier_id, id AS bill_id, number, date, due_date, net_amount + tax_amount AS total
  FROM "supplier_bills" WHERE status = 'POSTED'
  UNION ALL
  SELECT l.company_id, l.supplier_id, NULL, NULL, e.date, e.date + s.payment_days, l.credit
  FROM "journal_entries" e
  JOIN "journal_lines" l ON l.company_id = e.company_id AND l.entry_id = e.id
  JOIN "suppliers" s ON s.company_id = l.company_id AND s.id = l.supplier_id
  WHERE e.source_type = 'supplier' AND e.event LIKE 'opening:%' AND e.reversal_of_id IS NULL AND l.credit > 0
    AND NOT EXISTS (SELECT 1 FROM "journal_entries" r WHERE r.company_id = e.company_id AND r.reversal_of_id = e.id)
) d;
