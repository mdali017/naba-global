import type { DocumentType } from "../config/documents.js";
import type { Db } from "../lib/prisma.js";
import { takeNumbers } from "./sequence.service.js";

const tables = { dealer: "dealers", supplier: "suppliers", employee: "employees" } as const;
type CodedType = Extract<DocumentType, keyof typeof tables>;

/** Codes that are in use, in any letter case. */
export async function findCodes(db: Db, companyId: string, type: CodedType, codes: string[]) {
  const rows = await db.$queryRawUnsafe<{ code: string }[]>(
    // The table name comes from the fixed list above, everything else is a parameter.
    `SELECT code FROM erp.${tables[type]} WHERE company_id = $1::uuid AND lower(code) = ANY($2)`,
    companyId,
    codes.map((code) => code.toLowerCase()),
  );
  return rows.map((row) => row.code);
}

/** Gives a code to every record that came without one, skipping codes someone typed by hand. */
export async function withCodes<Input extends { code: string | null }>(
  db: Db,
  companyId: string,
  type: CodedType,
  inputs: Input[],
) {
  const typed = new Set(inputs.flatMap(({ code }) => (code ? [code.toLowerCase()] : [])));
  let missing = inputs.length - inputs.filter((input) => input.code).length;
  const free: string[] = [];
  while (missing > 0) {
    const codes = await takeNumbers(db, companyId, type, missing);
    const used = new Set((await findCodes(db, companyId, type, codes)).map((c) => c.toLowerCase()));
    free.push(...codes.filter((c) => !used.has(c.toLowerCase()) && !typed.has(c.toLowerCase())));
    missing = inputs.filter((input) => !input.code).length - free.length;
  }
  return inputs.map((input) => ({ ...input, code: input.code ?? free.shift()! }));
}
