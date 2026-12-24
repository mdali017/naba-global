import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate } from "../../lib/dates.js";
import { toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import type { ListEmployeesQuery } from "./employees.schema.js";

const named = { select: { id: true, name: true } } as const;

const employeeFields = {
  id: true,
  code: true,
  name: true,
  designation: named,
  department: named,
  mobile: true,
  email: true,
  address: true,
  joiningDate: true,
  photoId: true,
  membership: { select: { user: { select: { id: true, name: true, email: true } } } },
  isActive: true,
  createdAt: true,
} satisfies Prisma.EmployeeSelect;

type Row = Prisma.EmployeeGetPayload<{ select: typeof employeeFields }>;
const toEmployee = ({ membership, joiningDate, ...row }: Row) => ({
  ...row,
  joiningDate: joiningDate && fromDate(joiningDate),
  user: membership?.user ?? null,
});

export async function findEmployees(
  companyId: string,
  query: ListEmployeesQuery,
  page: { skip: number; take: number } = toSkipTake(query),
) {
  const { search, status, departmentId, designationId, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.EmployeeWhereInput = {
    companyId,
    departmentId,
    designationId,
    isActive: status && status === "active",
    OR: search
      ? [{ code: contains }, { name: contains }, { mobile: contains }, { email: contains }]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      select: employeeFields,
      orderBy: [
        sort === "joiningDate" ? { joiningDate: { sort: order, nulls: "last" } } : { [sort]: order },
        { id: "asc" },
      ],
      ...page,
    }),
    prisma.employee.count({ where }),
  ]);
  return { rows: rows.map(toEmployee), total };
}

export async function findEmployee(db: Db, companyId: string, id: string) {
  const row = await db.employee.findFirst({ where: { companyId, id }, select: employeeFields });
  return row && toEmployee(row);
}

export async function lockEmployee(db: Db, companyId: string, id: string) {
  await db.$queryRaw`
    SELECT id FROM erp.employees
    WHERE company_id = ${companyId}::uuid AND id = ${id}::uuid FOR NO KEY UPDATE`;
}

/** Accounts that no employee is linked to yet. */
export async function findFreeUsers(companyId: string) {
  const rows = await prisma.membership.findMany({
    where: { companyId, employee: null },
    select: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return rows.map((row) => row.user);
}
