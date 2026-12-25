-- A restore takes a while after it was approved.
ALTER TYPE "restore_status" ADD VALUE 'RUNNING' BEFORE 'REJECTED';

-- AlterTable
ALTER TABLE "backups" RENAME COLUMN "counts" TO "contents";
ALTER TABLE "backups" ADD COLUMN "error" TEXT;
ALTER TABLE "backups" ALTER COLUMN "size" TYPE BIGINT;

-- CreateIndex
CREATE UNIQUE INDEX "restore_requests_target_company_id_key" ON "restore_requests"("target_company_id");

-- Everything below cannot be described in the Prisma schema.

-- The same check as before, but with the company, so it finds the lines of a journal through the
-- index. Without it, every line that is posted made the database read the lines of all journals.
CREATE OR REPLACE FUNCTION "check_journal_balance"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entry UUID := CASE TG_TABLE_NAME WHEN 'journal_entries' THEN NEW.id ELSE (to_jsonb(NEW) ->> 'entry_id')::uuid END;
  difference NUMERIC;
BEGIN
  SELECT sum(debit) - sum(credit) INTO difference FROM erp.journal_lines
    WHERE company_id = NEW.company_id AND entry_id = entry;
  IF difference IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'journal entry % does not balance', entry;
  END IF;
  RETURN NULL;
END;
$$;
