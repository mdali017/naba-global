import type { DocumentType } from "../../config/documents.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { NumberingInput, ProfileInput } from "./settings.schema.js";

export async function findProfile(db: Db, companyId: string) {
  const { name, profile } = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { name: true, profile: true },
  });
  return {
    name,
    address: profile?.address ?? null,
    phone: profile?.phone ?? null,
    email: profile?.email ?? null,
    website: profile?.website ?? null,
    bin: profile?.bin ?? null,
    tin: profile?.tin ?? null,
    financialYearStart: profile?.financialYearStart ?? 7,
    invoiceTerms: profile?.invoiceTerms ?? null,
    documentFooter: profile?.documentFooter ?? null,
    logoId: profile?.logoId ?? null,
  };
}

export async function saveProfile(db: Db, companyId: string, { name, ...profile }: ProfileInput) {
  await db.company.update({ where: { id: companyId }, data: { name } });
  await db.companyProfile.upsert({
    where: { companyId },
    create: { companyId, ...profile },
    update: profile,
  });
}

export async function saveLogo(db: Db, companyId: string, logoId: string | null) {
  await db.companyProfile.upsert({
    where: { companyId },
    create: { companyId, logoId },
    update: { logoId },
  });
}

export const findSequences = (companyId: string) =>
  prisma.documentSequence.findMany({ where: { companyId } });

/** Waits for documents that are being numbered right now. */
export async function lockSequence(db: Db, companyId: string, type: DocumentType) {
  const [row] = await db.$queryRaw<NumberingInput[]>`
    SELECT prefix, digits, next_number AS "nextNumber" FROM erp.document_sequences
    WHERE company_id = ${companyId}::uuid AND type = ${type} FOR UPDATE`;
  return row;
}

export async function saveSequence(
  db: Db,
  companyId: string,
  type: DocumentType,
  data: NumberingInput,
) {
  await db.documentSequence.upsert({
    where: { companyId_type: { companyId, type } },
    create: { companyId, type, ...data },
    update: data,
  });
}
