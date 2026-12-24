import { randomUUID } from "node:crypto";
import { toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { pageMeta } from "../../lib/pagination.js";
import { type Db, isForeignKeyViolation, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { withCodes } from "../../services/code.service.js";
import { deleteFile, saveFile } from "../../services/file.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { assertMasters } from "../masters/masters.service.js";
import { changeAccess } from "../users/users.service.js";
import * as repository from "./employees.repository.js";
import type { EmployeeInput, ListEmployeesQuery } from "./employees.schema.js";

const codeTaken = () => new AppError(409, "CODE_TAKEN", "Another employee has this code");
const notFound = () => new AppError(404, "NOT_FOUND", "Employee not found");

export async function listEmployees(
  auth: AuthContext,
  query: ListEmployeesQuery,
  page?: { skip: number; take: number },
) {
  const { rows, total } = await repository.findEmployees(auth.companyId, query, page);
  return { data: rows, meta: pageMeta(query, total) };
}

export async function getEmployee(auth: AuthContext, id: string) {
  const row = await repository.findEmployee(prisma, auth.companyId, id);
  if (!row) throw notFound();
  return row;
}

/** Adds employees. Also used by the import. */
export async function insertEmployees(db: Db, companyId: string, inputs: EmployeeInput[]) {
  await assertMasters(
    db,
    companyId,
    inputs.flatMap((input) => [
      ["DESIGNATION", input.designationId],
      ["DEPARTMENT", input.departmentId],
    ]),
  );
  const employees = (await withCodes(db, companyId, "employee", inputs)).map((employee) => ({
    ...employee,
    id: randomUUID(),
    joiningDate: employee.joiningDate && toDate(employee.joiningDate),
  }));
  await db.employee.createMany({ data: employees.map((employee) => ({ ...employee, companyId })) });
  return employees.map(({ id, code }) => ({ id, code }));
}

/** An account belongs to one person at most, and to this company. */
async function assertFreeUser(db: Db, companyId: string, userId: string | null, employeeId?: string) {
  if (!userId) return;
  const member = await db.membership.findUnique({
    where: { companyId_userId: { companyId, userId } },
    select: { employee: { select: { id: true } } },
  });
  if (!member) throw new AppError(422, "VALIDATION_FAILED", "Not a user of this company");
  if (member.employee && member.employee.id !== employeeId) {
    throw new AppError(409, "USER_LINKED", "This account belongs to another employee");
  }
}

/** An employee in words, for the audit log. */
async function describe(db: Db, companyId: string, id: string) {
  const row = await repository.findEmployee(db, companyId, id);
  if (!row) throw notFound();
  const { id: _id, createdAt, photoId, designation, department, user, ...rest } = row;
  return {
    ...rest,
    designation: designation?.name ?? null,
    department: department?.name ?? null,
    account: user?.email ?? null,
  };
}

export async function createEmployee(auth: AuthContext, input: EmployeeInput, meta: RequestMeta) {
  const { companyId } = auth;
  try {
    return await prisma.$transaction(async (tx) => {
      await assertFreeUser(tx, companyId, input.userId);
      const [employee] = await insertEmployees(tx, companyId, [input]);
      await auditChange(tx, auth, meta, {
        action: "employee.create",
        targetType: "employee",
        targetId: employee!.id,
        after: await describe(tx, companyId, employee!.id),
      });
      return employee!;
    });
  } catch (error) {
    throw isUniqueViolation(error) ? codeTaken() : error;
  }
}

/** Someone who leaves loses their account at the same moment. Coming back does not open it again. */
export async function updateEmployee(
  auth: AuthContext,
  id: string,
  input: EmployeeInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      await repository.lockEmployee(tx, companyId, id);
      const before = await describe(tx, companyId, id);
      await assertFreeUser(tx, companyId, input.userId, id);
      await assertMasters(tx, companyId, [
        ["DESIGNATION", input.designationId],
        ["DEPARTMENT", input.departmentId],
      ]);
      await tx.employee.update({
        where: { companyId_id: { companyId, id } },
        data: {
          ...input,
          code: input.code ?? before.code,
          joiningDate: input.joiningDate && toDate(input.joiningDate),
        },
      });
      await auditChange(tx, auth, meta, {
        action: "employee.update",
        targetType: "employee",
        targetId: id,
        before,
        after: await describe(tx, companyId, id),
      });
      if (before.isActive && !input.isActive && input.userId) {
        await changeAccess(tx, auth, input.userId, false, meta);
      }
    });
  } catch (error) {
    throw isUniqueViolation(error) ? codeTaken() : error;
  }
}

/** Only an employee without any record. Others are switched off, so their history stays. */
export async function deleteEmployee(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      const before = await describe(tx, companyId, id);
      const { photoId } = await tx.employee.delete({
        where: { companyId_id: { companyId, id } },
        select: { photoId: true },
      });
      if (photoId) await deleteFile(tx, companyId, photoId);
      await auditChange(tx, auth, meta, {
        action: "employee.delete",
        targetType: "employee",
        targetId: id,
        before,
      });
    });
  } catch (error) {
    throw isForeignKeyViolation(error)
      ? new AppError(409, "IN_USE", "This employee has records")
      : error;
  }
}

export async function replacePhoto(
  auth: AuthContext,
  id: string,
  image: { content: Buffer; contentType: string } | null,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    await repository.lockEmployee(tx, companyId, id);
    const employee = await repository.findEmployee(tx, companyId, id);
    if (!employee) throw notFound();
    const photoId = image && (await saveFile(tx, companyId, image));
    await tx.employee.update({ where: { companyId_id: { companyId, id } }, data: { photoId } });
    if (employee.photoId) await deleteFile(tx, companyId, employee.photoId);
    await auditChange(tx, auth, meta, {
      action: image ? "employee.photo" : "employee.photo_remove",
      targetType: "employee",
      targetId: id,
      after: { name: employee.name },
    });
  });
}
