import type { PaymentMethod } from "../../generated/prisma/enums.js";
import { AppError } from "../../lib/errors.js";
import type { Db } from "../../lib/prisma.js";

/** Which kind of account money of each method goes through. */
const fits = { CASH: "CASH", BANK: "BANK", CHEQUE: "BANK", MOBILE: "MOBILE" } as const;

/** Makes sure that the account is one of the company's own and fits the way of paying. */
export async function assertMoneyAccount(
  db: Db,
  companyId: string,
  { accountId, method }: { accountId: string; method: PaymentMethod },
) {
  const account = await db.account.findFirst({
    where: { companyId, id: accountId, isActive: true, moneyKind: { not: null } },
    select: { name: true, moneyKind: true },
  });
  if (!account) throw new AppError(422, "VALIDATION_FAILED", "Unknown account");
  if (fits[method] !== account.moneyKind) {
    throw new AppError(422, "VALIDATION_FAILED", "This account does not fit the payment method");
  }
  return account.name;
}
