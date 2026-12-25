import type { Db } from "../../lib/prisma.js";
import { checkBooks } from "../../modules/accounts/closing.service.js";
import { companyTables, type Table } from "./tables.js";

/** Goes up when old files can no longer be read the same way. */
export const format = 1;

/** Totals of the books. A copy has to have exactly the same. */
export type Figures = Record<
  "money" | "stock" | "dealers" | "suppliers" | "employees" | "journals",
  string
>;

export type Contents = {
  /** How many rows of each table. */
  rows: Record<string, number>;
  figures: Figures;
};

export type Head = {
  format: number;
  company: { id: string; name: string };
  /** The last change of the database that this file knows about. */
  version: string;
  takenAt: string;
};
export type TableHead = { table: string; columns: string[] };

/** What the books of a company add up to right now. */
export async function figuresOf(db: Db, companyId: string): Promise<Figures> {
  const books = Object.fromEntries(
    (await checkBooks(db, companyId)).map(({ key, books }) => [key, books]),
  );
  const [row] = await db.$queryRaw<{ money: string }[]>`
    SELECT coalesce(sum(l.debit - l.credit), 0)::numeric(18, 2)::text AS money
    FROM erp.journal_lines l
    JOIN erp.accounts a ON a.company_id = l.company_id AND a.id = l.account_id
    WHERE l.company_id = ${companyId}::uuid AND a.money_kind IS NOT NULL`;
  return {
    money: row!.money,
    stock: books.stock!,
    dealers: books.dealers!,
    suppliers: books.suppliers!,
    employees: books.employees!,
    journals: books.balance!,
  };
}

/** The last migration that was applied. */
export async function databaseVersion(db: Db) {
  const [row] = await db.$queryRaw<{ name: string }[]>`
    SELECT migration_name AS name FROM erp._prisma_migrations
    WHERE finished_at IS NOT NULL ORDER BY migration_name DESC LIMIT 1`;
  return row!.name;
}

/** Everyone who is named anywhere in the records, so a copy knows them as well. No passwords. */
async function findUsers(db: Db, companyId: string, tables: Table[]) {
  const named = tables.flatMap(({ name, users }) =>
    users.map((column) => `SELECT "${column}" FROM erp."${name}" WHERE company_id = $1::uuid`),
  );
  return db.$queryRawUnsafe<{ row: string }[]>(
    `SELECT json_build_array(u.id::text, u.name, u.email, u.is_active::text)::text AS "row"
     FROM erp.users u WHERE u.id IN (${named.join(" UNION ")}) ORDER BY u.id`,
    companyId,
  );
}

/** Values are text, so amounts keep every digit. Files are base64. */
const asText = ({ name, type }: Table["columns"][number]) =>
  type === "bytea" ? `translate(encode("${name}", 'base64'), E'\\n', '')` : `"${name}"::text`;

/** The rows of a table, some at a time. */
async function* readTable(db: Db, companyId: string, { name, columns, parent }: Table) {
  // A few rows at a time where a row can be a file of some megabytes.
  const some = columns.some(({ type }) => type === "bytea") ? 5 : 2000;
  // The id comes from the database, and a cursor takes no parameters.
  await db.$executeRawUnsafe(
    `DECLARE backup_rows NO SCROLL CURSOR FOR
     SELECT json_build_array(${columns.map(asText).join(", ")})::text AS "row"
     FROM erp."${name}" WHERE company_id = '${companyId}'::uuid
     ${parent ? `ORDER BY "${parent}" IS NOT NULL` : ""}`,
  );
  for (;;) {
    const rows = await db.$queryRawUnsafe<{ row: string }[]>(`FETCH ${some} FROM backup_rows`);
    for (const { row } of rows) yield row;
    if (rows.length < some) break;
  }
  await db.$executeRawUnsafe("CLOSE backup_rows");
}

/**
 * All records of one company as lines of text. Call it in a transaction that sees the database as
 * it was at one moment, so nothing that is posted meanwhile is half in it. Fills `contents`.
 */
export async function* dumpCompany(
  db: Db,
  companyId: string,
  contents: Partial<Contents>,
): AsyncGenerator<string> {
  const company = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { id: true, name: true },
  });
  const head: Head = {
    format,
    company,
    version: await databaseVersion(db),
    takenAt: new Date().toISOString(),
  };
  yield JSON.stringify(head);

  const tables = await companyTables(db);
  yield JSON.stringify({ table: "users", columns: ["id", "name", "email", "is_active"] });
  for (const { row } of await findUsers(db, companyId, tables)) yield row;

  const rows: Record<string, number> = {};
  for (const table of tables) {
    const { name, columns } = table;
    const tableHead: TableHead = { table: name, columns: columns.map((column) => column.name) };
    yield JSON.stringify(tableHead);
    rows[name] = 0;
    for await (const row of readTable(db, companyId, table)) {
      rows[name] += 1;
      yield row;
    }
  }
  contents.rows = rows;
  contents.figures = await figuresOf(db, companyId);
  yield JSON.stringify({ end: rows });
}
