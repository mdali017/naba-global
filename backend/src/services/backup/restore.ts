import { createHash, randomUUID } from "node:crypto";
import { type Db, prisma } from "../../lib/prisma.js";
import { readBackup } from "./backup-file.js";
import {
  type Contents,
  databaseVersion,
  figuresOf,
  format,
  type Head,
  type TableHead,
} from "./dump.js";
import { BackupError } from "./errors.js";
import { companyTables, type Table } from "./tables.js";

type Row = (string | null)[];

/** Ids that are part of a text, by table and column. */
const idsInText: Record<string, string[]> = {
  audit_logs: ["target_id"],
  // Such as "invoice:<id>". With the old id, commissions would be worked out a second time.
  commissions: ["source_key"],
};
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/**
 * Gives every record of the copy an id of its own, always the same one for the same record, so all
 * links between them stay right. The first part of an id is the time it was made, which is kept:
 * records that sort by their id stay in order.
 */
export function renewIds(users: Map<string, string>, salt: string) {
  return (id: string) => {
    const user = users.get(id);
    if (user) return user;
    const hash = createHash("sha256").update(salt).update(id).digest("hex");
    // The version and variant stay, so it is still a proper id.
    return `${id.slice(0, 15)}${hash.slice(0, 3)}-${id[19]}${hash.slice(3, 6)}-${hash.slice(6, 18)}`;
  };
}

/** Finds everyone in this database. Someone who is not there gets an account without a password. */
async function matchUsers(db: Db, rows: Row[]) {
  const users = new Map<string, string>();
  for (const [id, name, email, isActive] of rows as [string, string, string, string][]) {
    const known =
      (await db.user.findUnique({ where: { id }, select: { id: true } })) ??
      (await db.user.findUnique({ where: { email }, select: { id: true } })) ??
      (await db.user.create({
        data: { id, name, email, isActive: isActive === "true" },
        select: { id: true },
      }));
    users.set(id, known.id);
  }
  return users;
}

const mostRows = 1000;
const mostText = 4 * 1024 * 1024;

/** Puts rows into a table a batch at a time, with new ids. */
function openTable(db: Db, table: Table, head: TableHead, renew: (id: string) => string) {
  const types = head.columns.map((name) => {
    const column = table.columns.find((entry) => entry.name === name);
    if (!column) throw new BackupError("OTHER_VERSION", `No column ${name} in ${table.name}`);
    return column.type;
  });
  const values = types.map((type, index) =>
    type === "bytea" ? `decode(r ->> ${index}, 'base64')` : `(r ->> ${index})::${type}`,
  );
  const inText = idsInText[table.name] ?? [];
  const change = head.columns.map((name, index) => {
    if (types[index] === "uuid") return renew;
    return inText.includes(name) ? (text: string) => text.replace(uuid, renew) : undefined;
  });

  let batch: string[] = [];
  let size = 0;
  async function flush() {
    if (batch.length === 0) return;
    await db.$executeRawUnsafe(
      `INSERT INTO erp."${table.name}" (${head.columns.map((name) => `"${name}"`).join(", ")})
       SELECT ${values.join(", ")}
       FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS rows(r, n) ORDER BY n`,
      `[${batch.join(",")}]`,
    );
    batch = [];
    size = 0;
  }
  return {
    async add(row: Row) {
      const text = JSON.stringify(
        row.map((value, index) => (value === null ? null : (change[index]?.(value) ?? value))),
      );
      batch.push(text);
      size += text.length;
      if (batch.length >= mostRows || size >= mostText) await flush();
    },
    flush,
  };
}

/** What a company has in the tables of a backup. */
async function countRows(db: Db, companyId: string, tables: string[]) {
  const [row] = await db.$queryRawUnsafe<Record<string, number>[]>(
    `SELECT ${tables
      .map((name) => `(SELECT count(*)::int FROM erp."${name}" WHERE company_id = $1::uuid) AS "${name}"`)
      .join(", ")}`,
    companyId,
  );
  return row!;
}

/** The same amounts and numbers, in whatever order. */
const same = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  Object.keys({ ...a, ...b }).every((key) => a[key] === b[key]);

export type Restored = { companyId: string; name: string; takenAt: string; contents: Contents };

/** Thrown to undo a trial on purpose. */
class Undo extends Error {
  constructor(readonly restored: Restored) {
    super("Only a trial");
  }
}

type Options = {
  /** What the copy has to add up to, as it was noted when the backup was made. */
  expected?: Contents;
  /** Only finds out whether it would work. Leaves nothing behind. */
  trial?: boolean;
  /** Makes the new ids predictable, so a test can compare every single value. */
  salt?: string;
  /** Saves what belongs to it in the same transaction. */
  onDone?: (db: Db, restored: Restored) => Promise<void>;
};

/**
 * Makes a new company out of a backup. It is suspended, so nobody works in it before someone
 * decides to, and nothing that exists is touched. All or nothing: a copy that is not exactly what
 * the backup says never comes into being.
 */
export async function restoreBackup(path: string, key: Buffer, options: Options = {}) {
  const { expected, trial = false, salt = randomUUID(), onDone } = options;
  const run = async (db: Db): Promise<Restored> => {
    const lines = readBackup(path, key);
    const next = async () => (await lines.next()).value as string | undefined;
    const head = JSON.parse((await next()) ?? "{}") as Head;
    const version = await databaseVersion(db);
    if (head.format !== format || head.version > version) {
      throw new BackupError("OTHER_VERSION", `Made by ${head.version}, this is ${version}`);
    }

    const tables = await companyTables(db);
    const userRows: Row[] = [];
    let renew: ((id: string) => string) | undefined;
    let current: ReturnType<typeof openTable> | undefined;
    let ended: Record<string, number> | undefined;

    /** The company comes after the users and before everything else. */
    async function start() {
      const change = renewIds(await matchUsers(db, userRows), salt);
      const original = await db.company.findUnique({
        where: { id: head.company.id },
        select: { planId: true, userLimit: true, paidUntil: true, graceDays: true },
      });
      await db.company.create({
        data: {
          ...original,
          id: change(head.company.id),
          name: head.company.name,
          status: "SUSPENDED",
        },
      });
      return change;
    }

    for (let line = await next(); line !== undefined; line = await next()) {
      const entry = JSON.parse(line) as Row | TableHead | { end: Record<string, number> };
      if (Array.isArray(entry)) {
        if (current) await current.add(entry);
        else userRows.push(entry);
        continue;
      }
      await current?.flush();
      if ("end" in entry) {
        ended = entry.end;
        continue;
      }
      if (entry.table === "users") continue;
      renew ??= await start();
      const table = tables.find(({ name }) => name === entry.table);
      if (!table) throw new BackupError("OTHER_VERSION", `No table ${entry.table}`);
      current = openTable(db, table, entry, renew);
    }
    if (!ended || !renew) throw new BackupError("FILE_CHANGED", "The end of the file is missing");

    const companyId = renew(head.company.id);
    const contents: Contents = {
      rows: await countRows(db, companyId, Object.keys(ended)),
      figures: await figuresOf(db, companyId),
    };
    const isSame =
      same(contents.rows, ended) &&
      (!expected ||
        (same(contents.rows, expected.rows) && same(contents.figures, expected.figures)));
    if (!isSame) throw new BackupError("NOT_THE_SAME", "The copy does not add up to the backup");

    const restored = { companyId, name: head.company.name, takenAt: head.takenAt, contents };
    await onDone?.(db, restored);
    // The balance of every journal is checked now, and not only when it is saved.
    await db.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
    if (trial) throw new Undo(restored);
    return restored;
  };

  try {
    return await prisma.$transaction(run, { maxWait: 60_000, timeout: 60 * 60_000 });
  } catch (error) {
    if (error instanceof Undo) return error.restored;
    throw error;
  }
}
