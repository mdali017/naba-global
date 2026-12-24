import { fromDate } from "../../lib/dates.js";
import { Decimal } from "../../lib/money.js";
import type { Db } from "../../lib/prisma.js";
import { findOpening } from "../../services/ledger.service.js";

/** Paid and returned so far per bill. Reversed payments and returns do not count. */
export async function settledAmounts(db: Db, companyId: string, billIds: string[]) {
  const paid = await db.supplierAllocation.groupBy({
    by: ["billId"],
    where: { companyId, billId: { in: billIds }, payment: { status: "POSTED" } },
    _sum: { amount: true },
  });
  const returned = await db.purchaseReturn.groupBy({
    by: ["billId"],
    where: { companyId, billId: { in: billIds }, status: "POSTED" },
    _sum: { netAmount: true, taxAmount: true },
  });
  const paidBy = new Map(paid.map((row) => [row.billId, new Decimal(row._sum.amount ?? 0)]));
  const returnedBy = new Map(
    returned.map((row) => [
      row.billId,
      new Decimal(row._sum.netAmount ?? 0).plus(row._sum.taxAmount ?? 0),
    ]),
  );
  return (billId: string) => {
    const zero = new Decimal(0);
    return { paid: paidBy.get(billId) ?? zero, returned: returnedBy.get(billId) ?? zero };
  };
}

export type OpenItem = {
  /** Empty for the opening balance. */
  billId: string | null;
  number: string | null;
  invoiceNumber: string | null;
  date: string;
  dueDate: string | null;
  total: Decimal;
  open: Decimal;
};

/** Everything we still owe a supplier, in the order it should be paid: opening balance, then by due date. */
export async function findOpenItems(db: Db, companyId: string, supplierId: string) {
  const bills = await db.supplierBill.findMany({
    where: { companyId, supplierId, status: "POSTED" },
    select: {
      id: true,
      number: true,
      invoiceNumber: true,
      date: true,
      dueDate: true,
      netAmount: true,
      taxAmount: true,
    },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
  });
  const settled = await settledAmounts(
    db,
    companyId,
    bills.map((bill) => bill.id),
  );
  const items = bills.map(({ id, date, dueDate, netAmount, taxAmount, ...bill }): OpenItem => {
    const total = new Decimal(netAmount).plus(taxAmount);
    const { paid, returned } = settled(id);
    return {
      ...bill,
      billId: id,
      date: fromDate(date),
      dueDate: fromDate(dueDate),
      total,
      open: total.minus(paid).minus(returned),
    };
  });

  const opening = await findOpening(db, companyId, "supplier", supplierId);
  if (opening && new Decimal(opening.amount).gt(0)) {
    const { _sum } = await db.supplierAllocation.aggregate({
      where: { companyId, billId: null, payment: { supplierId, status: "POSTED" } },
      _sum: { amount: true },
    });
    const total = new Decimal(opening.amount);
    items.unshift({
      billId: null,
      number: null,
      invoiceNumber: null,
      date: opening.date,
      dueDate: null,
      total,
      open: total.minus(_sum.amount ?? 0),
    });
  }
  return items.filter((item) => item.open.gt(0));
}
