import type { Prisma } from "../../generated/prisma/client.js";
import { momentText } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { type Contents, type Figures, figuresOf } from "../../services/backup/dump.js";
import { backupKey } from "../../services/backup/make.js";
import type { AuthContext } from "../auth/auth.repository.js";
import type { ListBackupsQuery, RestoreRequestInput } from "./backups.schema.js";
import { keepDays, startBackup } from "./run-backups.js";

const notFound = () => new AppError(404, "NOT_FOUND", "Backup not found");

const fields = {
  id: true,
  status: true,
  startedAt: true,
  finishedAt: true,
  size: true,
  error: true,
  createdBy: true,
} satisfies Prisma.BackupSelect;
type Row = Prisma.BackupGetPayload<{ select: typeof fields }>;

/** Names of the people who did something. Users who left the company still have one. */
export async function namesOf(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id) => id !== null))];
  const users = await prisma.user.findMany({
    where: { id: { in: wanted } },
    select: { id: true, name: true },
  });
  return new Map(users.map(({ id, name }) => [id, name]));
}

const present = (names: Map<string, string>, { createdBy, size, ...row }: Row) => ({
  ...row,
  size: size === null ? null : Number(size),
  /** Empty when it was made by itself. */
  by: createdBy && (names.get(createdBy) ?? null),
});

/** Those that can be restored, and those that went wrong. Not the ones that were removed by now. */
export async function listBackups({ companyId }: AuthContext, query: ListBackupsQuery) {
  const where = { companyId, removedAt: null };
  const [rows, total, requests] = await Promise.all([
    prisma.backup.findMany({
      where,
      select: fields,
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      ...toSkipTake(query),
    }),
    prisma.backup.count({ where }),
    prisma.restoreRequest.findMany({
      where: { companyId },
      select: {
        id: true,
        status: true,
        reason: true,
        createdAt: true,
        decidedAt: true,
        requestedBy: true,
        result: true,
        backup: { select: { startedAt: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);
  const names = await namesOf([
    ...rows.map((row) => row.createdBy),
    ...requests.map((row) => row.requestedBy),
  ]);
  return {
    data: rows.map((row) => present(names, row)),
    meta: {
      ...pageMeta(query, total),
      isReady: backupKey() !== undefined,
      keepDays,
      requests: requests.map(({ requestedBy, backup, ...row }) => ({
        ...row,
        by: names.get(requestedBy) ?? null,
        takenAt: backup.startedAt,
      })),
    },
  };
}

/** Makes one now, on top of the one that is made every night. */
export async function createBackup(auth: AuthContext, meta: RequestMeta) {
  const { companyId, userId } = auth;
  const key = backupKey();
  if (!key) throw new AppError(409, "BACKUP_NOT_SET_UP", "BACKUP_KEY is missing on this server");
  const { id } = await startBackup(companyId, key, {
    createdBy: userId,
    onStart: (tx, backupId) =>
      auditChange(tx, auth, meta, {
        action: "backup.create",
        targetType: "backup",
        targetId: backupId,
      }),
  });
  return { id };
}

/** Lists a person knows, next to the names of their tables. */
const lists = {
  products: "items",
  dealers: "dealers",
  suppliers: "suppliers",
  employees: "employees",
  orders: "sales_orders",
  invoices: "invoices",
  payments: "dealer_payments",
  purchaseOrders: "purchase_orders",
  productions: "productions",
  journals: "journal_entries",
} as const;
type Counts = Record<keyof typeof lists, number>;

async function countNow(db: Db, companyId: string) {
  const [row] = await db.$queryRawUnsafe<Counts[]>(
    `SELECT ${Object.entries(lists)
      .map(([key, name]) => `(SELECT count(*)::int FROM erp.${name} WHERE company_id = $1::uuid) AS "${key}"`)
      .join(", ")}`,
    companyId,
  );
  return row!;
}

/** What a backup has, next to what there is now, so it is clear what would be lost and won. */
export async function getBackup(auth: AuthContext, id: string) {
  const { companyId, permissions } = auth;
  const row = await prisma.backup.findFirst({
    where: { companyId, id, removedAt: null },
    select: { ...fields, contents: true },
  });
  if (!row) throw notFound();
  const { contents: saved, ...backup } = row;
  const contents = saved as unknown as Contents | null;
  const base = present(await namesOf([backup.createdBy]), backup);
  if (!contents) return base;

  // Amounts only for those who see them elsewhere as well.
  const seesBooks = permissions.includes("accounts.view") && permissions.includes("cost.view");
  const [counts, figures] = [
    await countNow(prisma, companyId),
    seesBooks ? await figuresOf(prisma, companyId) : undefined,
  ];
  const shown = ({ journals: _journals, ...amounts }: Figures) => amounts;
  return {
    ...base,
    then: {
      counts: Object.fromEntries(
        Object.entries(lists).map(([key, name]) => [key, contents.rows[name] ?? 0]),
      ) as Counts,
      ...(seesBooks && { figures: shown(contents.figures) }),
    },
    now: { counts, ...(figures && { figures: shown(figures) }) },
  };
}

/**
 * Asks the platform to restore a backup. A company can only ask for its own, and only the platform
 * decides: a restore makes a new company.
 */
export async function requestRestore(
  auth: AuthContext,
  backupId: string,
  { id, reason }: RestoreRequestInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM erp.companies WHERE id = ${companyId}::uuid FOR NO KEY UPDATE`;
    // Sent a second time: the first one counts.
    if (await tx.restoreRequest.findFirst({ where: { companyId, id }, select: { id: true } })) return;
    const backup = await tx.backup.findFirst({
      where: { companyId, id: backupId, status: "DONE", removedAt: null },
      select: { startedAt: true },
    });
    if (!backup) throw notFound();
    const open = await tx.restoreRequest.count({
      where: { companyId, status: { in: ["PENDING", "RUNNING"] } },
    });
    if (open > 0) throw new AppError(409, "RESTORE_OPEN", "Another request is not decided yet");
    await tx.restoreRequest.create({
      data: { id, companyId, backupId, reason, requestedBy: userId },
    });
    await auditChange(tx, auth, meta, {
      action: "restore.request",
      targetType: "restore",
      targetId: id,
      after: { date: momentText(backup.startedAt) },
      reason,
    });
  });
  return { id };
}
