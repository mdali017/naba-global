import { Prisma } from "../../generated/prisma/client.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import { takeNumber } from "../../services/sequence.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { lockEmployee } from "../employees/employees.repository.js";
import { assertMoneyAccount } from "../money-accounts/check-account.js";
import { randomUUID } from "node:crypto";
import { payoutFields, presentPayout } from "./payout-fields.js";
import type {
  ListSalariesQuery,
  NewDirectSalaryInput,
  NewSalaryInput,
  SalaryInput,
} from "./salaries.schema.js";

const kind = "salary";

const fields = {
  id: true,
  number: true,
  month: true,
  payable: true,
  deduction: true,
  advanceUsed: true,
  status: true,
  employee: { select: { id: true, code: true, name: true } },
  payments: { select: payoutFields, orderBy: { number: "asc" } },
} satisfies Prisma.SalarySelect;

type Row = Prisma.SalaryGetPayload<{ select: typeof fields }>;

const monthOf = (month: Date) => fromDate(month).slice(0, 7);
const monthStart = (month: string) => toDate(`${month}-01`);

/** What is left for the employee, and how much of it was paid. */
export function amountsOf({ payable, deduction, advanceUsed, payments }: Row) {
  const toPay = new Decimal(payable).minus(deduction).minus(advanceUsed);
  const paid = sum(
    payments.filter((row) => row.status === "POSTED").map((row) => row.amount),
  );
  return { toPay, paid, open: toPay.minus(paid) };
}

function present({ payments, ...row }: Row) {
  const { toPay, paid, open } = amountsOf({ payments, ...row });
  return {
    ...row,
    month: monthOf(row.month),
    payable: moneyText(row.payable),
    deduction: moneyText(row.deduction),
    advanceUsed: moneyText(row.advanceUsed),
    toPay: moneyText(toPay),
    paid: moneyText(paid),
    open: moneyText(row.status === "POSTED" ? open : 0),
  };
}

export async function listSalaries({ companyId }: AuthContext, query: ListSalariesQuery) {
  const { search, status, employeeId, month, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.SalaryWhereInput = {
    companyId,
    status,
    employeeId,
    month: month && monthStart(month),
    OR: search
      ? [{ number: contains }, { employee: { OR: [{ name: contains }, { code: contains }] } }]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.salary.findMany({
      where,
      select: fields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.salary.count({ where }),
  ]);
  return { data: rows.map(present), meta: pageMeta(query, total) };
}

export async function getSalary({ companyId }: AuthContext, id: string) {
  const row = await prisma.salary.findFirst({
    where: { companyId, id },
    select: { ...fields, note: true },
  });
  if (!row) throw documentNotFound();
  return { ...present(row), payments: row.payments.map(presentPayout) };
}

/** Employees with the advance each of them still has to work off. */
export function listPeople(db: Db, companyId: string, employeeId?: string) {
  const only = employeeId ? Prisma.sql`AND e.id = ${employeeId}::uuid` : Prisma.empty;
  return db.$queryRaw<
    { id: string; code: string; name: string; isActive: boolean; advance: string }[]
  >`
    SELECT e.id::text, e.code, e.name, e.is_active AS "isActive",
      (coalesce((SELECT sum(p.amount) FROM erp.salary_payments p
          WHERE p.company_id = e.company_id AND p.employee_id = e.id
            AND p.salary_id IS NULL AND p.status = 'POSTED'), 0)
        - coalesce((SELECT sum(s.advance_used) FROM erp.salaries s
          WHERE s.company_id = e.company_id AND s.employee_id = e.id
            AND s.status = 'POSTED'), 0))::numeric(18, 2)::text AS advance
    FROM erp.employees e WHERE e.company_id = ${companyId}::uuid ${only}
    ORDER BY e.name, e.code`;
}

/** Checks an entered salary. The caller holds the lock on the employee. */
async function check(db: Db, companyId: string, input: SalaryInput, id: string) {
  const [employee] = await listPeople(db, companyId, input.employeeId);
  if (!employee) throw new AppError(422, "VALIDATION_FAILED", "Unknown employee");
  const month = monthStart(input.month);
  const same = await db.salary.count({
    where: {
      companyId,
      employeeId: input.employeeId,
      month,
      id: { not: id },
      status: { in: ["DRAFT", "PENDING", "POSTED"] },
    },
  });
  if (same > 0) throw new AppError(409, "SALARY_EXISTS", "This month already has a salary");
  const earned = new Decimal(input.payable).minus(input.deduction);
  if (earned.lte(0) || earned.lt(input.advanceUsed)) {
    throw new AppError(422, "VALIDATION_FAILED", "More is taken off than there is");
  }
  if (new Decimal(input.advanceUsed).gt(employee.advance)) {
    throw new AppError(409, "EXCEEDS_ADVANCE", "More than the advance of the employee", {
      available: moneyText(employee.advance),
    });
  }
  return {
    employee: employee.name,
    month: input.month,
    payable: moneyText(input.payable),
    deduction: moneyText(input.deduction),
    advanceUsed: moneyText(input.advanceUsed),
  };
}

export function createSalary(
  auth: AuthContext,
  { id, ...input }: NewSalaryInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    await lockEmployee(tx, companyId, input.employeeId);
    const summary = await check(tx, companyId, input, id);
    await tx.salary.create({
      data: {
        ...input,
        id,
        companyId,
        number,
        month: monthStart(input.month),
        createdBy: userId,
      },
    });
    return summary;
  });
}

/** Whatever changes the pay of an employee waits for the change before it. */
export async function lockSalary(db: Db, companyId: string, id: string, allowed: string) {
  const where = { companyId_id: { companyId, id } };
  const found = await db.salary.findUnique({ where, select: { employeeId: true } });
  if (!found) throw documentNotFound();
  await lockEmployee(db, companyId, found.employeeId);
  await lockDocument(db, kind, companyId, id, allowed);
  return db.salary.findUniqueOrThrow({ where, select: fields });
}

export async function updateSalary(
  auth: AuthContext,
  id: string,
  input: SalaryInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number, employee } = await lockSalary(tx, companyId, id, "DRAFT");
    if (employee.id !== input.employeeId) await lockEmployee(tx, companyId, input.employeeId);
    const summary = await check(tx, companyId, input, id);
    await tx.salary.update({
      where: { companyId_id: { companyId, id } },
      data: { ...input, month: monthStart(input.month) },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.update`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary },
    });
  });
}

export async function cancelSalary(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { number } = await lockSalary(tx, companyId, id, "DRAFT");
    await tx.salary.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "CANCELLED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.cancel`,
      targetType: kind,
      targetId: id,
      after: { name: number },
    });
  });
}

/** Books the salary as an expense of its month, once. Paying it later is no expense any more. */
export async function postSalary(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const salary = await lockSalary(tx, companyId, id, "DRAFT");
    const { number, employee, payable, deduction, advanceUsed } = salary;
    const month = monthOf(salary.month);
    const input = {
      employeeId: employee.id,
      month,
      payable: moneyText(payable),
      deduction: moneyText(deduction),
      advanceUsed: moneyText(advanceUsed),
      note: null,
    };
    // The advance may have been used or given back since this was entered.
    const summary = await check(tx, companyId, input, id);
    const [year = 0, monthNumber = 0] = month.split("-").map(Number);
    const lastDay = fromDate(new Date(Date.UTC(year, monthNumber, 0)));
    await postJournal(tx, auth, {
      date: lastDay < today() ? lastDay : today(),
      sourceType: kind,
      sourceId: id,
      sourceNumber: number,
      event: "post",
      description: `${employee.name}, ${month}`,
      lines: [
        { account: "salaries", debit: new Decimal(payable).minus(deduction) },
        { account: "employeeAdvances", credit: new Decimal(advanceUsed) },
        { account: "salariesPayable", credit: amountsOf(salary).toPay },
      ],
    });
    await tx.salary.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "POSTED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.post`,
      targetType: kind,
      targetId: id,
      after: { name: number, ...summary },
    });
  });
}

export async function reverseSalary(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const salary = await lockSalary(tx, companyId, id, "POSTED");
    if (amountsOf(salary).paid.gt(0)) {
      throw new AppError(409, "HAS_PAYMENTS", "Reverse the payments first");
    }
    await reverseSource(tx, auth, { sourceType: kind, sourceId: id }, { date: today(), reason });
    await tx.salary.update({
      where: { companyId_id: { companyId, id } },
      data: { status: "REVERSED" },
    });
    await auditChange(tx, auth, meta, {
      action: `${kind}.reverse`,
      targetType: kind,
      targetId: id,
      before: { name: salary.number },
      reason,
    });
  });
}

/**
 * Adds a salary and immediately books it as an expense of that month (status = POSTED),
 * with an optional immediate payment so no separate Draft -> Post step is needed.
 */
export function createDirectSalary(
  auth: AuthContext,
  { id, payment, ...input }: NewDirectSalaryInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  return createOnce(kind, auth, meta, id, async (tx, number) => {
    await lockEmployee(tx, companyId, input.employeeId);
    const summary = await check(tx, companyId, input, id);
    const toPay = new Decimal(input.payable).minus(input.deduction).minus(input.advanceUsed);
    if (payment && new Decimal(payment.amount).gt(toPay)) {
      throw new AppError(409, "EXCEEDS_DUE", "More than what is still open", {
        open: moneyText(toPay),
      });
    }
    if (payment) await assertMoneyAccount(tx, companyId, payment);

    await tx.salary.create({
      data: {
        ...input,
        id,
        companyId,
        number,
        month: monthStart(input.month),
        status: "POSTED",
        createdBy: userId,
      },
    });

    const [year = 0, monthNumber = 0] = input.month.split("-").map(Number);
    const lastDay = fromDate(new Date(Date.UTC(year, monthNumber, 0)));
    const postDate = lastDay < today() ? lastDay : today();
    await postJournal(tx, auth, {
      date: postDate,
      sourceType: kind,
      sourceId: id,
      sourceNumber: number,
      event: "post",
      description: `${summary.employee}, ${input.month}`,
      lines: [
        { account: "salaries", debit: new Decimal(input.payable).minus(input.deduction) },
        { account: "employeeAdvances", credit: new Decimal(input.advanceUsed) },
        { account: "salariesPayable", credit: toPay },
      ],
    });

    if (payment) {
      const payId = randomUUID();
      const payDate = payment.date ?? today();
      const payNumber = await takeNumber(tx, companyId, "salaryPayment");
      await tx.salaryPayment.create({
        data: {
          id: payId,
          companyId,
          number: payNumber,
          employeeId: input.employeeId,
          salaryId: id,
          date: toDate(payDate),
          amount: moneyText(payment.amount),
          method: payment.method,
          accountId: payment.accountId,
          reference: payment.reference ?? null,
          createdBy: userId,
        },
      });
      await postJournal(tx, auth, {
        date: payDate,
        sourceType: "salaryPayment",
        sourceId: payId,
        sourceNumber: payNumber,
        event: "post",
        description: summary.employee,
        lines: [
          { account: "salariesPayable", debit: new Decimal(payment.amount) },
          { accountId: payment.accountId, credit: new Decimal(payment.amount) },
        ],
      });
    }

    return {
      ...summary,
      status: "POSTED",
      ...(payment && { paid: moneyText(payment.amount) }),
    };
  });
}
