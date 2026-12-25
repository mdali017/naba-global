import type { Db } from "../../lib/prisma.js";

/** Not in a backup: sign-ins, and what is only about running the platform. */
export const leftOut = [
  "sessions",
  "password_links",
  "support_grants",
  "backups",
  "restore_requests",
];

export type Table = {
  name: string;
  columns: { name: string; type: string }[];
  /** Columns that may hold the id of a user. Users belong to no company. */
  users: string[];
  /** Points to another row of the same table, such as a reversal to what it reverses. */
  parent?: string;
};

type ColumnRow = { table: string; name: string; type: string };
type LinkRow = { table: string; target: string; columns: string[] };

/**
 * Every table with records of a company, each one after those it points to. The database itself is
 * asked, so a table that is added later is in the next backup without anyone thinking of it.
 */
export async function companyTables(db: Db): Promise<Table[]> {
  const columns = await db.$queryRaw<ColumnRow[]>`
    SELECT c.relname::text AS "table", a.attname::text AS name,
      format_type(a.atttypid, a.atttypmod) AS type
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relnamespace = 'erp'::regnamespace AND c.relkind = 'r'
      AND EXISTS (SELECT 1 FROM pg_attribute t
        WHERE t.attrelid = c.oid AND t.attname = 'company_id' AND NOT t.attisdropped)
    ORDER BY c.relname, a.attnum`;
  const links = await db.$queryRaw<LinkRow[]>`
    SELECT c.relname::text AS "table", t.relname::text AS target,
      ARRAY(SELECT a.attname::text FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attnum = ANY(k.conkey) AND a.attname <> 'company_id') AS columns
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_class t ON t.oid = k.confrelid
    WHERE k.contype = 'f' AND k.connamespace = 'erp'::regnamespace`;

  const names = [...new Set(columns.map((column) => column.table))].filter(
    (name) => !leftOut.includes(name),
  );
  const tables = names.map((name): Table & { needs: string[] } => {
    const own = columns.filter((column) => column.table === name);
    const mine = links.filter((link) => link.table === name && names.includes(link.target));
    // A link to a membership is one to a user: it holds the company and the id of the user.
    const toRecords = mine
      .filter((link) => link.target !== "memberships")
      .flatMap((link) => link.columns);
    return {
      name,
      columns: own.map((column) => ({ name: column.name, type: column.type })),
      users: own
        .filter((column) => column.type === "uuid" && !["id", "company_id"].includes(column.name))
        .map((column) => column.name)
        .filter((column) => !toRecords.includes(column)),
      parent: mine.find((link) => link.target === name)?.columns[0],
      needs: mine.map((link) => link.target).filter((target) => target !== name),
    };
  });

  const sorted: Table[] = [];
  let left = tables;
  while (left.length > 0) {
    const waiting = new Set(left.map((table) => table.name));
    const ready = left.filter((table) => !table.needs.some((name) => waiting.has(name)));
    if (ready.length === 0) throw new Error(`Tables that need each other: ${[...waiting].join(", ")}`);
    sorted.push(...ready.map(({ needs: _needs, ...table }) => table));
    left = left.filter((table) => !ready.includes(table));
  }
  return sorted;
}
