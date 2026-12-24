import type { Prisma } from "../../generated/prisma/client.js";
import { today } from "../../lib/dates.js";
import { Decimal, type DecimalValue, moneyText, sum } from "../../lib/money.js";
import type { Db } from "../../lib/prisma.js";
import { findDebts } from "../../services/dealer-credit.service.js";
import { partyBalances } from "../../services/ledger.service.js";
import { getSalesSettings } from "../pricing/pricing.service.js";

/** Approved orders less what was already invoiced from them, so a part is never counted twice. */
async function unbilledValue(db: Db, companyId: string, dealerId: string) {
  const open: Prisma.SalesOrderWhereInput = {
    companyId,
    dealerId,
    status: { in: ["APPROVED", "PARTLY_DELIVERED"] },
  };
  const orders = await db.salesOrder.aggregate({ where: open, _sum: { total: true } });
  const invoiced = await db.invoice.aggregate({
    where: { companyId, order: open },
    _sum: { total: true },
  });
  return new Decimal(orders._sum.total ?? 0).minus(invoiced._sum.total ?? 0);
}

export type CreditProblem = "LIMIT" | "OVERDUE" | "TERMS";

/**
 * May this dealer order this much? Exposure is what they owe now (less any advance), approved
 * orders that are not invoiced yet, and the new order.
 */
export async function checkCredit(
  db: Db,
  companyId: string,
  dealerId: string,
  order: { total: DecimalValue; paymentDays: number },
) {
  const dealer = await db.dealer.findUniqueOrThrow({
    where: { companyId_id: { companyId, id: dealerId } },
    select: { creditMode: true, creditLimit: true, creditDays: true },
  });
  const { blockOverdue } = await getSalesSettings(db, companyId);
  const balances = await partyBalances(db, companyId, "dealer", [dealerId]);
  const outstanding = balances.get(dealerId) ?? new Decimal(0);
  const unbilled = await unbilledValue(db, companyId, dealerId);
  const exposure = outstanding.plus(unbilled).plus(order.total);
  const debts = await findDebts(db, companyId, dealerId);
  const overdue = sum(debts.filter((debt) => debt.dueDate < today()).map((debt) => debt.open));

  // Someone who only buys for cash pays first, so there is no credit at all.
  const limit = dealer.creditMode === "CASH_ONLY" ? new Decimal(0) : new Decimal(dealer.creditLimit);
  const days = dealer.creditMode === "CASH_ONLY" ? 0 : dealer.creditDays;
  const problems: CreditProblem[] = [];
  if (dealer.creditMode !== "UNLIMITED" && exposure.gt(limit)) problems.push("LIMIT");
  if (blockOverdue && overdue.gt(0)) problems.push("OVERDUE");
  if (order.paymentDays > days) problems.push("TERMS");
  return {
    mode: dealer.creditMode,
    limit: moneyText(limit),
    days,
    outstanding: moneyText(outstanding),
    unbilled: moneyText(unbilled),
    orderTotal: moneyText(order.total),
    exposure: moneyText(exposure),
    overdue: moneyText(overdue),
    problems,
  };
}
