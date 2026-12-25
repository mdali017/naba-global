import type { Prisma } from "../../generated/prisma/client.js";
import { fromDate, today, toDate } from "../../lib/dates.js";
import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, roundMoney, sum } from "../../lib/money.js";
import { type Db, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { takeNumbers } from "../../services/sequence.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { periodOf } from "../../lib/periods.js";

type Rule = Prisma.CommissionRuleModel;
type Sale = { id: string; number: string; dealerId: string; date: string; net: Decimal; collected: Decimal };

/** What a rule gives on this much sales. */
export function commissionOn(rule: Pick<Rule, "kind" | "value" | "minAmount">, basis: Decimal) {
  if (basis.lte(0) || basis.lt(rule.minAmount)) return new Decimal(0);
  return rule.kind === "AMOUNT"
    ? new Decimal(rule.value)
    : roundMoney(basis.times(rule.value).dividedBy(100));
}

/**
 * Sales without VAT and transport, less what came back. "collected" is the part of them that was
 * paid for: credit notes and commissions are not collections.
 */
async function findSales(db: Db, companyId: string, rule: Rule): Promise<Sale[]> {
  const invoices = await db.invoice.findMany({
    where: {
      companyId,
      dealerId: rule.dealerId ?? undefined,
      date: { gte: rule.startsOn, lte: rule.endsOn ?? undefined },
    },
    select: { id: true, number: true, dealerId: true, date: true, netAmount: true, total: true },
    orderBy: { number: "asc" },
  });
  const returns = new Map(
    (
      await db.salesReturn.groupBy({
        by: ["invoiceId"],
        where: { companyId, status: "POSTED" },
        _sum: { netAmount: true, total: true },
      })
    ).map((row) => [row.invoiceId, row._sum]),
  );
  const payments = new Map(
    (
      await db.dealerAllocation.groupBy({
        by: ["targetId"],
        where: {
          companyId,
          target: "INVOICE",
          source: { in: ["PAYMENT", "OPENING"] },
          voidedAt: null,
        },
        _sum: { amount: true },
      })
    ).map((row) => [row.targetId, row._sum.amount]),
  );
  return invoices.map(({ id, number, dealerId, date, netAmount, total }) => {
    const back = returns.get(id);
    const net = new Decimal(netAmount).minus(back?.netAmount ?? 0);
    const due = new Decimal(total).minus(back?.total ?? 0);
    const paid = new Decimal(payments.get(id) ?? 0);
    const share = due.lte(0) ? new Decimal(0) : Decimal.min(paid.dividedBy(due), 1);
    return { id, number, dealerId, date: fromDate(date), net, collected: net.times(share) };
  });
}

type Group = {
  dealerId: string;
  sourceKey: string;
  sourceLabel: string | null;
  from: string;
  to: string;
  sales: Sale[];
};

/** One group per invoice, or per dealer and finished month or year. */
function groupSales(sales: Sale[], rule: Rule, yearStartsIn: number) {
  const groups = new Map<string, Group>();
  for (const sale of sales) {
    const { dealerId, id, number, date } = sale;
    if (rule.period === "INVOICE") {
      const sourceKey = `invoice:${id}`;
      groups.set(sourceKey, {
        dealerId,
        sourceKey,
        sourceLabel: number,
        from: date,
        to: date,
        sales: [sale],
      });
      continue;
    }
    const { from, to } = periodOf(date, rule.period, yearStartsIn);
    if (to >= today()) continue;
    const group = groups.get(dealerId + from) ?? {
      dealerId,
      sourceKey: `period:${from}`,
      sourceLabel: null,
      from,
      to,
      sales: [],
    };
    group.sales.push(sale);
    groups.set(dealerId + from, group);
  }
  return [...groups.values()];
}

/** What a rule still has to give, or take back, compared with what was worked out before. */
async function findDifferences(db: Db, companyId: string, rule: Rule, yearStartsIn: number) {
  const earlier = await db.commission.findMany({
    where: { companyId, ruleId: rule.id },
    select: { dealerId: true, sourceKey: true, round: true, amount: true, status: true },
  });
  const rows = [];
  for (const group of groupSales(await findSales(db, companyId, rule), rule, yearStartsIn)) {
    const { sales, from, to, ...source } = group;
    const before = earlier.filter(
      (row) => row.dealerId === group.dealerId && row.sourceKey === group.sourceKey,
    );
    if (!rule.isActive && before.length === 0) continue;
    const basis = roundMoney(
      sum(sales.map((sale) => (rule.basis === "COLLECTED" ? sale.collected : sale.net))),
    );
    const given = sum(before.filter((row) => row.status !== "REVERSED").map((row) => row.amount));
    const amount = commissionOn(rule, basis).minus(given);
    if (amount.isZero()) continue;
    rows.push({
      ...source,
      companyId,
      ruleId: rule.id,
      round: Math.max(0, ...before.map((row) => row.round)) + 1,
      periodFrom: toDate(from),
      periodTo: toDate(to),
      basisAmount: moneyText(basis),
      amount: moneyText(amount),
    });
  }
  return rows;
}

/**
 * Works out every commission that is due by now. It only adds what is missing: doing it twice
 * gives nothing new, and after a return or a payment it adds the difference, which can be negative.
 */
export async function workOutCommissions(auth: AuthContext, meta: RequestMeta) {
  const { companyId } = auth;
  return prisma.$transaction(async (tx) => {
    // Two people pressing the button wait for each other here.
    const [settings] = await tx.$queryRaw<{ on: boolean }[]>`
      SELECT commission_enabled AS on FROM erp.sales_settings
      WHERE company_id = ${companyId}::uuid FOR UPDATE`;
    if (!settings?.on) throw new AppError(409, "SWITCHED_OFF", "Commissions are switched off");
    const profile = await tx.companyProfile.findUnique({
      where: { companyId },
      select: { financialYearStart: true },
    });
    const rules = await tx.commissionRule.findMany({
      where: { companyId, startsOn: { lte: toDate(today()) } },
      orderBy: { createdAt: "asc" },
    });
    const rows = [];
    for (const rule of rules) {
      const start = profile?.financialYearStart ?? 7;
      rows.push(...(await findDifferences(tx, companyId, rule, start)));
    }
    if (rows.length === 0) return { count: 0, amount: "0.00" };
    const numbers = await takeNumbers(tx, companyId, "commission", rows.length);
    await tx.commission.createMany({
      data: rows.map((row, index) => ({ ...row, number: numbers[index]! })),
    });
    const result = { count: rows.length, amount: moneyText(sum(rows.map((row) => row.amount))) };
    await auditChange(tx, auth, meta, {
      action: "commission.work_out",
      targetType: "commission",
      after: result,
    });
    return result;
  });
}
