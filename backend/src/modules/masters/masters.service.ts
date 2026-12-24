import type { MasterKind } from "../../generated/prisma/enums.js";
import { AppError } from "../../lib/errors.js";
import { type Db, isForeignKeyViolation, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import type { MasterInput } from "./masters.schema.js";

/** Makes sure that every id a form sends is on the right list of this company. */
export async function assertMasters(
  db: Db,
  companyId: string,
  refs: [kind: MasterKind, id: string | null | undefined][],
) {
  const wanted = refs.filter((ref): ref is [MasterKind, string] => Boolean(ref[1]));
  if (wanted.length === 0) return;
  const rows = await db.masterValue.findMany({
    where: { companyId, id: { in: wanted.map(([, id]) => id) } },
    select: { id: true, kind: true },
  });
  const kinds = new Map(rows.map((row) => [row.id, row.kind]));
  const wrong = wanted.find(([kind, id]) => kinds.get(id) !== kind);
  if (wrong) throw new AppError(422, "VALIDATION_FAILED", `Not on the ${wrong[0]} list`);
}

const nameTaken = () => new AppError(409, "NAME_TAKEN", "This name is already on the list");

export const listMasters = (companyId: string, kind: MasterKind) =>
  prisma.masterValue.findMany({
    where: { companyId, kind },
    select: { id: true, name: true, isActive: true },
    orderBy: { name: "asc" },
  });

async function getMaster(db: Db, companyId: string, kind: MasterKind, id: string) {
  const row = await db.masterValue.findFirst({
    where: { companyId, kind, id },
    select: { name: true, isActive: true },
  });
  if (!row) throw new AppError(404, "NOT_FOUND", "Entry not found");
  return row;
}

export async function createMaster(
  auth: AuthContext,
  kind: MasterKind,
  input: MasterInput,
  meta: RequestMeta,
) {
  try {
    return await prisma.$transaction(async (tx) => {
      const { id } = await tx.masterValue.create({
        data: { ...input, kind, companyId: auth.companyId },
        select: { id: true },
      });
      await auditChange(tx, auth, meta, {
        action: "master.create",
        targetType: kind.toLowerCase(),
        targetId: id,
        after: input,
      });
      return { id };
    });
  } catch (error) {
    throw isUniqueViolation(error) ? nameTaken() : error;
  }
}

export async function updateMaster(
  auth: AuthContext,
  kind: MasterKind,
  id: string,
  input: MasterInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      const before = await getMaster(tx, companyId, kind, id);
      await tx.masterValue.update({ where: { companyId_id: { companyId, id } }, data: input });
      await auditChange(tx, auth, meta, {
        action: "master.update",
        targetType: kind.toLowerCase(),
        targetId: id,
        before,
        after: input,
      });
    });
  } catch (error) {
    throw isUniqueViolation(error) ? nameTaken() : error;
  }
}

/** Only while nothing uses it. Otherwise it can be switched off, which hides it from new entries. */
export async function deleteMaster(
  auth: AuthContext,
  kind: MasterKind,
  id: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      const before = await getMaster(tx, companyId, kind, id);
      await tx.masterValue.delete({ where: { companyId_id: { companyId, id } } });
      await auditChange(tx, auth, meta, {
        action: "master.delete",
        targetType: kind.toLowerCase(),
        targetId: id,
        before,
      });
    });
  } catch (error) {
    throw isForeignKeyViolation(error)
      ? new AppError(409, "IN_USE", "This entry is used elsewhere")
      : error;
  }
}
