-- CreateEnum
CREATE TYPE "master_kind" AS ENUM ('CATEGORY', 'BRAND', 'SIZE', 'SHADE', 'UNIT', 'TERRITORY');

-- CreateTable
CREATE TABLE "company_profiles" (
    "company_id" UUID NOT NULL,
    "address" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "bin" TEXT,
    "tin" TEXT,
    "financial_year_start" SMALLINT NOT NULL DEFAULT 7,
    "invoice_terms" TEXT,
    "document_footer" TEXT,
    "logo_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "company_profiles_pkey" PRIMARY KEY ("company_id"),
    CONSTRAINT "company_profiles_financial_year_start_check" CHECK ("financial_year_start" BETWEEN 1 AND 12)
);

-- CreateTable
CREATE TABLE "files" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "content_type" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "master_values" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" "master_kind" NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "master_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_sequences" (
    "company_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "digits" SMALLINT NOT NULL,
    "next_number" INTEGER NOT NULL,

    CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("company_id", "type"),
    CONSTRAINT "document_sequences_next_number_check" CHECK ("next_number" > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "company_profiles_company_id_logo_id_key" ON "company_profiles"("company_id", "logo_id");

-- CreateIndex
CREATE UNIQUE INDEX "files_company_id_id_key" ON "files"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "master_values_company_id_id_key" ON "master_values"("company_id", "id");

-- "Litre" and "litre" are the same entry. Prisma cannot describe an index on an expression.
CREATE UNIQUE INDEX "master_values_company_id_kind_name_key" ON "master_values"("company_id", "kind", lower("name"));

-- AddForeignKey
ALTER TABLE "company_profiles" ADD CONSTRAINT "company_profiles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_profiles" ADD CONSTRAINT "company_profiles_company_id_logo_id_fkey" FOREIGN KEY ("company_id", "logo_id") REFERENCES "files"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "files" ADD CONSTRAINT "files_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_values" ADD CONSTRAINT "master_values_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_sequences" ADD CONSTRAINT "document_sequences_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
