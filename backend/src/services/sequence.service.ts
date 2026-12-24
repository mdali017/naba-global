import { documentDefaults, type DocumentType, formatNumber } from "../config/documents.js";
import type { Db } from "../lib/prisma.js";

/**
 * Takes the next numbers of a document. Call it inside the transaction that saves the documents:
 * others wait for the row until then, so numbers have no gaps and are never given twice.
 */
export async function takeNumbers(db: Db, companyId: string, type: DocumentType, count: number) {
  const { prefix, digits } = documentDefaults[type];
  const [row] = await db.$queryRaw<{ prefix: string; digits: number; first: number }[]>`
    INSERT INTO erp.document_sequences (company_id, type, prefix, digits, next_number)
    VALUES (${companyId}::uuid, ${type}, ${prefix}, ${digits}, 1 + ${count}::int)
    ON CONFLICT (company_id, type)
      DO UPDATE SET next_number = erp.document_sequences.next_number + ${count}::int
    RETURNING prefix, digits, next_number - ${count}::int AS first`;
  return Array.from({ length: count }, (_, index) =>
    formatNumber(row!.prefix, row!.digits, row!.first + index),
  );
}

export async function takeNumber(db: Db, companyId: string, type: DocumentType) {
  const [number] = await takeNumbers(db, companyId, type, 1);
  return number!;
}
