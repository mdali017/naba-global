import type { Prisma } from "../../generated/prisma/client.js";
import { today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText } from "../../lib/money.js";
import { pageMeta, toSkipTake } from "../../lib/pagination.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { createOnce, documentNotFound, lockDocument } from "../../services/document.service.js";
import { postJournal, reverseSource } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { lockEmployee } from "../employees/employees.repository.js";
import { assertMoneyAccount } from "../money-accounts/check-account.js";
import { payoutFields, presentPayout } from "./payout-fields.js";
import type { AdvanceInput, ListPayoutsQuery, PayoutInput } from "./salaries.schema.js";
import { amountsOf, listPeople, lockSalary } from "./salaries.service.js";

const kind = "salaryPayment";

export async function listPayouts({ companyId }: AuthContext, query: ListPayoutsQuery) {
  const { search, status, employeeId, kind: what, from, to, sort, order } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const where: Prisma.SalaryPaymentWhereInput = {
    companyId,
    status,
    employeeId,
    salaryId: what && (what === "advance" ? null : { not: null }),
    date: { gte: from && toDate(from), lte: to && toDate(to) },
    OR: search
      ? [{ number: contains }, { reference: contains }, { employee: { name: contains } }]
      : undefined,
  };
  const [rows, total] = await Promise.all([
    prisma.salaryPayment.findMany({
      where,
      select: payoutFields,
      orderBy: [{ [sort]: order }, { number: order }],
      ...toSkipTake(query),
    }),
    prisma.salaryPayment.count({ where }),
  ]);
  return { data: rows.map(presentPayout), meta: pageMeta(query, total) };
}

export async function getPayout({ companyId }: AuthContext, id: string) {
  const where = { companyId_id: { companyId, id } };
  const row = await prisma.salaryPayment.findUnique({ where, select: payoutFields });
  if (!row) throw documentNotFound();
  return presentPayout(row);
}

/** Hands the money out and books it at once. */
async function pay(
  db: Db,
  auth: AuthContext,
  number: string,
  input: PayoutInput & { employeeId: string; salaryId: string | null },
) {
  const { companyId, userId } = auth;
  const { id, date, amount, method, accountId } = input;
  const account = await assertMoneyAccount(db, companyId, input);
  const [employee] = await listPeople(db, companyId, input.employeeId);
  if (!employee) throw new AppError(422, "VALIDATION_FAILED", "Unknown employee");
  await db.salaryPayment.create({
    data: { ...input, companyId, number, date: toDate(date), createdBy: userId },
  });
  await postJournal(db, auth, {
    date,
    sourceType: kind,
    sourceId: id,
    sourceNumber: number,
    event: "post",
    description: employee.name,
    lines: [
      { account: input.salaryId ? "salariesPayable" : "employeeAdvances", debit: amount },
      { accountId, credit: amount },
    ],
  });
  return { employee: employee.name, date, amount: moneyText(amount), method, account };
}

/** Pays a salary, all of it or a part, and never more than what is open. */
export function paySalary(
  auth: AuthContext,
  salaryId: string,
  input: PayoutInput,
  meta: RequestMeta,
) {
  return createOnce(kind, auth, meta, input.id, async (tx, number) => {
    const salary = await lockSalary(tx, auth.companyId, salaryId, "POSTED");
    const { open } = amountsOf(salary);
    if (new Decimal(input.amount).gt(open)) {
      throw new AppError(409, "EXCEEDS_DUE", "More than what is still open", {
        open: moneyText(open),
      });
    }
    return pay(tx, auth, number, { ...input, salaryId, employeeId: salary.employee.id });
  });
}

/** Money before it is earned. A later salary takes it off. */
export function giveAdvance(auth: AuthContext, input: AdvanceInput, meta: RequestMeta) {
  return createOnce(kind, auth, meta, input.id, async (tx, number) => {
    await lockEmployee(tx, auth.companyId, input.employeeId);
    return pay(tx, auth, number, { ...input, salaryId: null });
  });
}

export async function reversePayout(
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const where = { companyId_id: { companyId, id } };
    const payout = await tx.salaryPayment.findUnique({ where, select: payoutFields });
    if (!payout) throw documentNotFound();
    await lockEmployee(tx, companyId, payout.employee.id);
    const { number } = await lockDocument(tx, kind, companyId, id, "POSTED");
    if (!payout.salary) {
      const [employee] = await listPeople(tx, companyId, payout.employee.id);
      if (new Decimal(employee?.advance ?? 0).lt(payout.amount)) {
        throw new AppError(409, "DEPENDS_ON_LATER", "A salary has already used this advance");
      }
    }
    await reverseSource(tx, auth, { sourceType: kind, sourceId: id }, { date: today(), reason });
    await tx.salaryPayment.update({ where, data: { status: "REVERSED" } });
    await auditChange(tx, auth, meta, {
      action: `${kind}.reverse`,
      targetType: kind,
      targetId: id,
      before: { name: number, amount: moneyText(payout.amount) },
      reason,
    });
  });
}
