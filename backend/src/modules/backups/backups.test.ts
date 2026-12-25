import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { env } from "../../config/env.js";
import { lastNight } from "../../jobs/backups.job.js";
import { prisma } from "../../lib/prisma.js";
import { readBackup } from "../../services/backup/backup-file.js";
import { dumpCompany } from "../../services/backup/dump.js";
import { problemOf } from "../../services/backup/errors.js";
import { backupKey, backupPath } from "../../services/backup/make.js";
import { renewIds, restoreBackup } from "../../services/backup/restore.js";
import { companyTables, leftOut } from "../../services/backup/tables.js";
import { fillCompany } from "../../testing/business.js";
import { signInAs } from "../../testing/client.js";
import { createPlatformAdmin, createTestCompany, createTestItem } from "../../testing/fixtures.js";
import { createMarket, type Market } from "../../testing/market.js";
import { startTestDatabase } from "../../testing/test-database.js";
import { finishBackups, noteInterrupted, runDueBackups } from "./run-backups.js";

type Client = Market["admin"];
type Rows = Record<string, (string | null)[][]>;

const key = backupKey()!;
let m: Market;
let platform: Client;
let stranger: Client;
let strangerId: string;
let dealerId: string;

beforeAll(async () => {
  m = await createMarket("Backups");
  platform = await signInAs((await createPlatformAdmin()).email);
  const other = await createTestCompany("Backups 2");
  strangerId = other.company.id;
  stranger = await signInAs(other.admin.email);
  ({ dealerId } = await fillCompany(m));
}, 60_000);
afterAll(async () => {
  await finishBackups();
  await rm(env.BACKUP_DIR, { recursive: true, force: true });
});

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
const companies = () => prisma.company.count();

/** Makes a backup through the API and waits for it. */
async function backUp(by: Client = m.admin) {
  const { id } = await m.ok(by.post("/backups"));
  await finishBackups();
  const { data } = (await by.get("/backups")).body;
  return data.find((row: { id: string }) => row.id === id);
}

/** Lines of a backup as rows per table, with the names of the columns. */
async function parse(lines: AsyncIterable<string>) {
  const rows: Rows = {};
  const columns: Record<string, string[]> = {};
  let table = "";
  for await (const line of lines) {
    const entry = JSON.parse(line);
    if (Array.isArray(entry)) rows[table]!.push(entry);
    else if (entry.table) {
      table = entry.table;
      columns[table] = entry.columns;
      rows[table] = [];
    }
  }
  return { rows, columns };
}
const readFileOf = (id: string, companyId = m.companyId) =>
  parse(readBackup(backupPath(companyId, id), key));
const readNow = (companyId: string) => prisma.$transaction((tx) => parse(dumpCompany(tx, companyId, {})));

const sorted = (rows: (string | null)[][]) => rows.map((row) => JSON.stringify(row)).sort();

describe("a backup", () => {
  it("has every table of the company, and in this test every one of them is filled", async () => {
    const backup = await backUp();
    expect(backup).toMatchObject({ status: "DONE", error: null, by: "Test Admin" });
    const { rows } = await readFileOf(backup.id);
    const tables = await prisma.$queryRaw<{ name: string }[]>`
      SELECT table_name::text AS name FROM information_schema.columns
      WHERE table_schema = 'erp' AND column_name = 'company_id'
        AND table_name NOT IN (SELECT table_name FROM information_schema.views WHERE table_schema = 'erp')`;
    const expected = tables.map(({ name }) => name).filter((name) => !leftOut.includes(name));
    expect(Object.keys(rows).sort()).toEqual([...expected, "users"].sort());
    for (const [table, found] of Object.entries(rows)) expect(found.length, table).toBeGreaterThan(0);

    // Nothing of another company, and no password.
    const text = JSON.stringify(rows);
    expect(text).not.toContain(strangerId);
    expect(text).not.toContain("$argon2");
  });

  it("cannot be read without the key, and does not show anything of what is in it", async () => {
    const { id, size } = await backUp();
    const path = backupPath(m.companyId, id);
    const file = await readFile(path);
    expect(file.length).toBe(size);
    for (const word of ["Backups", "Example Dealer", "Rent", "example.test"]) {
      expect(file.includes(Buffer.from(word))).toBe(false);
    }
    const other = readBackup(path, randomBytes(32));
    expect(problemOf(await other.next().catch((error: unknown) => error))).toBe("OTHER_KEY");
  });

  it("puts tables after the ones they point to, so a new one finds its place by itself", async () => {
    const names = (await companyTables(prisma)).map(({ name }) => name);
    for (const [first, then] of [
      ["roles", "memberships"],
      ["memberships", "dealers"],
      ["invoices", "invoice_lines"],
      ["supplier_bills", "goods_receipts"],
      ["journal_lines", "bank_matches"],
    ]) {
      expect(names.indexOf(first!), `${first} before ${then}`).toBeLessThan(names.indexOf(then!));
    }
  });
});

describe("a restore", () => {
  let backup: { id: string };
  let copyId: string;
  let before: Awaited<ReturnType<typeof readNow>>;
  const ask = (by: Client, backupId: string, id = randomUUID()) =>
    by.post(`/backups/${backupId}/restore`, { id, reason: "A wrong import" });
  const requests = async (query = "") => (await platform.get(`/platform/restores?${query}`)).body;

  it("shows what a backup has next to what there is now", async () => {
    backup = await backUp();
    await m.pay(dealerId, "123.45");
    await m.dealer({ name: "Added after the backup" });
    const { then, now } = await m.ok(m.admin.get(`/backups/${backup.id}`));
    expect(now.counts).toEqual({
      ...then.counts,
      dealers: then.counts.dealers + 1,
      payments: then.counts.payments + 1,
      journals: then.counts.journals + 1,
    });
    expect(Number(now.figures.money) - Number(then.figures.money)).toBeCloseTo(123.45, 2);
    expect(Number(now.figures.dealers) - Number(then.figures.dealers)).toBeCloseTo(-123.45, 2);
    expect(now.figures.stock).toBe(then.figures.stock);
  });

  it("can only be asked for by an admin, about a backup of the own company, once at a time", async () => {
    for (const client of [m.accounts, m.sales, m.store]) {
      expect((await client.get("/backups")).status).toBe(403);
      expect((await client.post("/backups")).status).toBe(403);
      expect((await ask(client, backup.id)).status).toBe(403);
    }
    expect((await stranger.get(`/backups/${backup.id}`)).status).toBe(404);
    expect((await ask(stranger, backup.id)).status).toBe(404);
    expect((await stranger.get("/backups")).body.data).toEqual([]);

    const id = randomUUID();
    expect(await m.ok(ask(m.admin, backup.id, id))).toEqual({ id });
    // Sent again, because the first answer got lost.
    expect(await m.ok(ask(m.admin, backup.id, id))).toEqual({ id });
    expect(codeOf(await ask(m.admin, backup.id))).toBe("RESTORE_OPEN");

    // The company cannot decide about it itself, and the platform learns nothing about its books.
    expect((await m.admin.post(`/platform/restores/${id}/approve`)).status).toBe(401);
    expect((await m.admin.get("/platform/restores")).status).toBe(401);
    const { data } = await requests("status=PENDING");
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ id, by: "Test Admin", reason: "A wrong import", copy: null });
    expect(JSON.stringify(data)).not.toMatch(/figures|contents|rows|money/);

    await m.ok(platform.post(`/platform/restores/${id}/reject`, { reason: "Ask again tomorrow" }));
    expect(codeOf(await platform.post(`/platform/restores/${id}/approve`))).toBe("WRONG_STATUS");
    const [request] = (await m.admin.get("/backups")).body.meta.requests;
    expect(request).toMatchObject({ status: "REJECTED", result: { reason: "Ask again tomorrow" } });
  });

  it("makes a suspended copy with exactly what the backup has, and changes nothing else", async () => {
    const { id } = await m.ok(ask(m.admin, backup.id));
    before = await readNow(m.companyId);
    const count = await companies();
    await m.ok(platform.post(`/platform/restores/${id}/approve`));
    await finishBackups();
    const [done] = (await requests()).data;
    expect(done, JSON.stringify(done)).toMatchObject({ id, status: "DONE", copy: { status: "SUSPENDED" } });
    expect(await companies()).toBe(count + 1);
    copyId = done.copy.id;

    const saved = await readFileOf(backup.id);
    const copy = await readNow(copyId);
    expect(copy.columns).toEqual(saved.columns);
    for (const [table, rows] of Object.entries(saved.rows)) {
      // The copy knows on top of it that it was restored, and by whom.
      const added = ["audit_logs", "users"].includes(table) ? 1 : 0;
      expect(copy.rows[table]!.length, table).toBe(rows.length + added);
    }
    // The original is as it was. Its log tells what happened.
    const after = await readNow(m.companyId);
    const added = after.rows.audit_logs!.length - before.rows.audit_logs!.length;
    expect(added).toBe(2);
    delete after.rows.audit_logs;
    delete before.rows.audit_logs;
    expect(after.rows).toEqual(before.rows);
    const log = await m.ok(m.admin.get("/audit-log?area=restore"));
    expect(log.map((entry: { action: string }) => entry.action).slice(0, 3)).toEqual([
      "restore.done",
      "restore.approve",
      "restore.request",
    ]);
  });

  it("keeps every value, and gives every record and every link to it the same new id", async () => {
    const path = backupPath(m.companyId, backup.id);
    const trial = await restoreBackup(path, key, { salt: "x", trial: true });
    const { companyId } = await restoreBackup(path, key, { salt: "test", expected: trial.contents });
    const [saved, copy] = [await readFileOf(backup.id), await readNow(companyId)];
    const users = new Map(saved.rows.users!.map(([id]) => [id!, id!]));
    const renew = renewIds(users, "test");
    const types = new Map((await companyTables(prisma)).map((table) => [table.name, table.columns]));

    const old = new Set<string>([m.companyId]);
    for (const [table, rows] of Object.entries(saved.rows)) {
      const at = saved.columns[table]!.indexOf("id");
      if (table !== "users" && at >= 0) for (const row of rows) old.add(row[at]!);
    }
    for (const [table, rows] of Object.entries(saved.rows)) {
      const names = saved.columns[table]!;
      const isId = names.map(
        (name) =>
          types.get(table)?.find((column) => column.name === name)?.type === "uuid" ||
          (table === "audit_logs" && name === "target_id"),
      );
      const wanted = rows.map((row) =>
        row.map((value, index) => {
          if (value === null) return null;
          if (isId[index] && /^[0-9a-f-]{36}$/.test(value)) return renew(value);
          if (names[index] === "source_key") return value.replace(/[0-9a-f-]{36}$/, renew);
          return value;
        }),
      );
      expect(sorted(copy.rows[table]!), table).toEqual(sorted(wanted));
      // No id of the original is left anywhere, except in what the log says about long ago.
      const json = names.map((name) => name === "before" || name === "after");
      for (const row of copy.rows[table]!) {
        const text = row.filter((_value, index) => !json[index]).join(" ");
        for (const id of text.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ?? []) {
          expect(old.has(id), `${table}: ${id}`).toBe(false);
        }
      }
    }
    // New ids are proper ids, for everything in the API that checks them.
    expect(renew(m.companyId)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }, 60_000);

  it("is only used in place of the original, never next to it", async () => {
    const change = (id: string, step: string) =>
      platform.post(`/platform/companies/${id}/${step}`, { reason: "Going back" });
    const refused = await change(copyId, "activate");
    expect(refused.body.error).toMatchObject({
      code: "USERS_ELSEWHERE",
      details: { company: 'ব্যাকআপ "Test" <Company>' },
    });
    const shown = await m.ok(platform.get(`/platform/companies/${copyId}`));
    expect(shown.copyOf).toMatchObject({ id: m.companyId, status: "ACTIVE" });

    const path = "/reports/trial-balance?from=2020-01-01";
    const now = await m.ok(m.admin.get(path));
    await m.ok(change(m.companyId, "suspend"));
    await m.ok(change(copyId, "activate"));
    expect(codeOf(await change(m.companyId, "activate"))).toBe("USERS_ELSEWHERE");

    // The same people, with the same passwords, are in the copy now. It is as it was that moment.
    expect((await m.admin.get("/dealers")).status).toBe(401);
    const admin = await signInAs(m.adminUser.email);
    const { data: dealers } = (await admin.get("/dealers?pageSize=100")).body;
    expect(dealers.map(({ name }: { name: string }) => name)).not.toContain("Added after the backup");
    const then = await m.ok(admin.get(path));
    const total = (rows: { values: { debit: string } }[]) =>
      rows.reduce((sum, row) => sum + Number(row.values.debit), 0);
    expect(total(now) - total(then)).toBeCloseTo(123.45, 2);
    const closing = await m.ok(admin.get("/accounts/closing"));
    expect(closing.checks.every(({ agrees }: { agrees: boolean }) => agrees)).toBe(true);

    // Everything goes on: files open, numbers continue, and nothing is worked out a second time.
    expect((await admin.download("/settings/logo")).body.length).toBeGreaterThan(50);
    const [order] = await m.ok(admin.get("/purchase-orders"));
    const [paper] = await m.ok(admin.get(`/purchase-orders/${order.id}/files`));
    const file = await admin.download(`/purchase-orders/${order.id}/files/${paper.fileId}`);
    expect(file.body.length).toBe(200_009);
    const { data: orders } = (await admin.get("/orders?status=PENDING")).body;
    await m.ok(admin.post(`/orders/${orders[0].id}/approve`, { overrideReason: "Test" }));
    const commissions = (await admin.get("/commissions")).body.meta.total;
    await m.ok(admin.post("/commissions/work-out"));
    expect((await admin.get("/commissions")).body.meta.total).toBe(commissions);

    await m.ok(change(copyId, "suspend"));
    await m.ok(change(m.companyId, "activate"));
    m.admin = await signInAs(m.adminUser.email);
    expect((await m.admin.get("/dealers?search=Added")).body.meta.total).toBe(1);
  });

  it("leaves nothing behind when the file was changed, belongs to another key or does not add up", async () => {
    const path = backupPath(m.companyId, backup.id);
    const good = await readFile(path);
    const count = await companies();
    const problem = async (work: Promise<unknown>) => problemOf(await work.then(() => undefined, (error: unknown) => error));

    expect(await problem(restoreBackup(path, randomBytes(32)))).toBe("OTHER_KEY");
    const { contents } = await restoreBackup(path, key, { trial: true });
    const wrong = { ...contents, figures: { ...contents.figures, stock: "0.01" } };
    expect(await problem(restoreBackup(path, key, { expected: wrong }))).toBe("NOT_THE_SAME");

    const { id } = await m.ok(ask(m.admin, backup.id));
    for (const at of [40, Math.floor(good.length / 2), good.length - 1]) {
      const bad = Buffer.from(good);
      bad[at] = bad[at]! ^ 1;
      await writeFile(path, bad);
      expect(await problem(restoreBackup(path, key)), String(at)).toBe("FILE_CHANGED");
    }
    await m.ok(platform.post(`/platform/restores/${id}/approve`));
    await finishBackups();
    const [failed] = (await requests("status=FAILED")).data;
    expect(failed).toMatchObject({ id, copy: null, result: { error: "FILE_CHANGED" } });
    expect(await companies()).toBe(count);
    await writeFile(path, good);
  }, 60_000);
});

describe("every night", () => {
  it("is two o'clock in Bangladesh", () => {
    // 01:59 and 02:00 on 26 December there are 19:59 and 20:00 the day before in UTC.
    expect(lastNight(new Date("2026-12-25T19:59:00Z")).toISOString()).toBe("2026-12-24T20:00:00.000Z");
    expect(lastNight(new Date("2026-12-25T20:00:00Z")).toISOString()).toBe("2026-12-25T20:00:00.000Z");
    expect(lastNight(new Date("2026-12-26T10:00:00Z")).toISOString()).toBe("2026-12-25T20:00:00.000Z");
  });

  it("backs up every active company once, and removes files after 30 days", async () => {
    const since = new Date();
    // Other tests share this database. Their companies have a backup already.
    const others = await prisma.company.findMany({
      where: { id: { notIn: [m.companyId, strangerId] } },
      select: { id: true },
    });
    await prisma.backup.createMany({
      data: others.map(({ id }) => ({ companyId: id, status: "DONE" as const, startedAt: new Date() })),
    });
    const [oldest] = (await m.admin.get("/backups?pageSize=1&page=3")).body.data;
    const asked = await backUp();
    await m.ok(
      m.admin.post(`/backups/${asked.id}/restore`, { id: randomUUID(), reason: "Kept until decided" }),
    );
    const long = new Date(Date.now() - 31 * 24 * 60 * 60_000);
    await prisma.backup.updateMany({ where: { id: { in: [oldest.id, asked.id] } }, data: { startedAt: long } });

    await runDueBackups(since);
    const count = () => prisma.backup.count({ where: { companyId: { in: [m.companyId, strangerId] } } });
    const all = await count();
    await runDueBackups(since);
    expect(await count()).toBe(all);
    const [own] = (await stranger.get("/backups")).body.data;
    expect(own).toMatchObject({ status: "DONE", by: null });

    expect(existsSync(backupPath(m.companyId, oldest.id))).toBe(false);
    expect((await m.admin.get(`/backups/${oldest.id}`)).status).toBe(404);
    expect(existsSync(backupPath(m.companyId, asked.id))).toBe(true);
    expect((await m.admin.get(`/backups/${asked.id}`)).status).toBe(200);
  }, 60_000);

  it("tells the admin when it goes wrong, and tries again an hour later", async () => {
    const notices = async () =>
      (await m.ok(stranger.get("/notifications"))).filter(({ key }: { key: string }) => key === "backup");
    expect(await notices()).toEqual([]);
    // A file is where the folder of this company should be.
    const folder = dirname(backupPath(strangerId, "x"));
    await rm(folder, { recursive: true, force: true });
    await writeFile(folder, "in the way");
    const failed = await backUp(stranger);
    expect(failed).toMatchObject({ status: "FAILED", error: "NO_ACCESS", size: null });
    expect(await notices()).toEqual([{ key: "backup", count: 1 }]);

    const since = new Date();
    await runDueBackups(since);
    expect((await stranger.get("/backups")).body.data[0].id).toBe(failed.id);
    await rm(folder);
    const hourAgo = new Date(Date.now() - 61 * 60_000);
    await prisma.backup.update({ where: { id: failed.id }, data: { startedAt: hourAgo } });
    await runDueBackups(since);
    expect((await stranger.get("/backups")).body.data[0]).toMatchObject({ status: "DONE" });
    expect(await notices()).toEqual([]);
  }, 60_000);

  it("notes after a start what was going on when the server stopped", async () => {
    const { id } = await prisma.backup.create({ data: { companyId: strangerId } });
    const part = `${backupPath(strangerId, id)}.part`;
    await mkdir(dirname(part), { recursive: true });
    await writeFile(part, "half a file");
    // A second one makes no sense while one is running.
    expect((await m.ok(stranger.post("/backups"))).id).toBe(id);
    await noteInterrupted();
    expect(existsSync(part)).toBe(false);
    const [row] = (await stranger.get("/backups")).body.data;
    expect(row).toMatchObject({ id, status: "FAILED", error: "INTERRUPTED" });
  });

  it("keeps every row when there are more than are read at once", async () => {
    const companyId = strangerId;
    const { id: itemId } = await createTestItem(companyId);
    const { id: changedBy } = await prisma.user.findFirstOrThrow({ where: { memberships: { some: { companyId } } } });
    await prisma.itemPrice.createMany({
      data: Array.from({ length: 5001 }, (_, index) => ({
        companyId, itemId, changedBy, kind: "COST" as const, price: `${index}.123456`,
      })),
    });
    const { id } = await backUp(stranger);
    const { rows } = await readFileOf(id, companyId);
    expect(rows.item_prices).toHaveLength(5001);
    expect(new Set(sorted(rows.item_prices!)).size).toBe(5001);
    const { contents } = await restoreBackup(backupPath(companyId, id), key, { trial: true });
    expect(contents.rows.item_prices).toBe(5001);
    expect(existsSync(join(env.BACKUP_DIR, companyId, `${id}.naba.part`))).toBe(false);
  }, 60_000);
});

// The usual test database does one thing at a time. See TEST_DATABASE_URL in global-setup.ts.
describe.skipIf(inject("connections") === 1)("while others go on working", () => {
  let busy: Market;
  beforeAll(async () => {
    busy = await createMarket("Busy");
  }, 60_000);
  const backupsOf = () => prisma.backup.count({ where: { companyId: busy.companyId } });

  it("is made once, also when several servers find at the same time that it is due", async () => {
    const since = new Date();
    await Promise.all([runDueBackups(since), runDueBackups(since), runDueBackups(since)]);
    expect(await backupsOf()).toBe(1);
  }, 60_000);

  it("has whole postings only, however many are made meanwhile", async () => {
    const item = await busy.goods("50", { stock: "500", cost: "20" });
    const buyers = await Promise.all(Array.from({ length: 5 }, () => busy.dealer()));
    const orders = await Promise.all(buyers.map((id) => busy.order(id, [busy.sell(item, "40")])));
    const journals = () => prisma.journalEntry.count({ where: { companyId: busy.companyId } });
    const before = await journals();
    const workers = buyers.map(async (id, index) => {
      for (let round = 0; round < 8; round += 1) {
        await busy.pay(id, "12.34");
        await busy.deliver(orders[index]!, ["5"]);
      }
    });
    // Somewhere in the middle of it.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const backup = await backUp(busy.admin);
    await Promise.all(workers);

    expect(backup.status).toBe("DONE");
    const { contents } = await prisma.backup.findUniqueOrThrow({ where: { id: backup.id } });
    const { rows } = contents as unknown as { rows: Record<string, number> };
    expect(rows.journal_entries).toBeGreaterThan(before);
    expect(rows.journal_entries).toBeLessThan(await journals());
    // The trial checks that every journal balances and that the totals are those of that moment.
    const { contents: found } = await restoreBackup(backupPath(busy.companyId, backup.id), key, {
      trial: true,
      expected: contents as never,
    });
    expect(found.rows).toEqual(rows);
    expect(Number(found.figures.stock)).toBeGreaterThan(0);
    await busy.expectBooksToAgree();
  }, 60_000);

  it("is restored once, also when several people approve it at the same time", async () => {
    const [newest] = (await busy.admin.get("/backups")).body.data;
    const id = randomUUID();
    await m.ok(busy.admin.post(`/backups/${newest.id}/restore`, { id, reason: "At the same time" }));
    const count = await companies();
    const approve = () => platform.post(`/platform/restores/${id}/approve`);
    const answers = await Promise.all([approve(), approve(), approve()]);
    expect(answers.map(({ status }) => status).sort()).toEqual([202, 409, 409]);
    await finishBackups();
    expect(await companies()).toBe(count + 1);
  }, 60_000);
});

describe("when the whole database is gone", () => {
  it("brings a company back from its file alone, into an empty database", async () => {
    const { id } = await backUp();
    const saved = await readFileOf(id);
    const file = backupPath(m.companyId, id);
    const { contents } = await prisma.backup.findUniqueOrThrow({ where: { id } });
    const database = await startTestDatabase();
    const run = async (...args: string[]) => {
      const script = ["--import", "tsx", "src/scripts/restore-backup.ts", ...args];
      const environment = { ...process.env, DATABASE_URL: database.url, LOG_LEVEL: "silent" };
      return (await promisify(execFile)(process.execPath, script, { env: environment })).stdout;
    };
    const query = async (text: string) => (await database.db.query<Record<string, unknown>>(text)).rows;
    try {
      expect(await run(file)).toContain("is back as it was at");
      const [company] = await query("SELECT id, name, status FROM erp.companies");
      expect(company).toMatchObject({ name: 'ব্যাকআপ "Test" <Company>', status: "SUSPENDED" });
      const [{ lines, balance }] = (await query(
        "SELECT count(*)::int AS lines, sum(debit - credit)::text AS balance FROM erp.journal_lines",
      )) as [{ lines: number; balance: string }];
      expect([lines, Number(balance)]).toEqual([saved.rows.journal_lines!.length, 0]);
      // Everyone is there, and has to choose a new password.
      const users = await query("SELECT email, password_hash FROM erp.users");
      expect(users.map(({ email }) => email).sort()).toEqual(saved.rows.users!.map((row) => row[2]).sort());
      expect(users.every((user) => user.password_hash === null)).toBe(true);

      // The monthly trial: restores the newest backup of everyone, and leaves nothing behind.
      const copy = backupPath(String(company!.id), id);
      await mkdir(dirname(copy), { recursive: true });
      await copyFile(file, copy);
      await query("UPDATE erp.companies SET status = 'ACTIVE'");
      await database.db.query(
        "INSERT INTO erp.backups (id, company_id, status, contents) VALUES ($1, $2, 'DONE', $3)",
        [id, company!.id, JSON.stringify(contents)],
      );
      expect(await run("--trial")).toMatch(/^OK +ব্যাকআপ/);
      expect(await query("SELECT id FROM erp.companies")).toHaveLength(1);
    } finally {
      await database.stop();
    }
  }, 120_000);
});
