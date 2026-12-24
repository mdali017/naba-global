import type { AccountKey } from "../../config/accounts.js";
import type { AccountType, MoneyKind, VoucherType } from "../../generated/prisma/enums.js";

/** What an account is for. It decides which vouchers may use it. */
export type AccountGroup =
  | "money"
  | "expense"
  | "income"
  | "loan"
  | "asset"
  | "capital"
  | "drawing"
  | "opening"
  /** No lists behind it, so a journal by hand may correct it. */
  | "free"
  /** Follows from dealers, suppliers, stock or salaries, and never by hand. */
  | "control";

const builtIn: Partial<Record<AccountKey, AccountGroup>> = {
  otherExpenses: "expense",
  financeCosts: "expense",
  otherIncome: "income",
  loans: "loan",
  fixedAssets: "asset",
  capital: "capital",
  drawings: "drawing",
  openingBalances: "opening",
  inputTax: "free",
  outputTax: "free",
  scrap: "free",
};

/** Accounts the company adds itself. */
const own: Record<AccountType, AccountGroup> = {
  EXPENSE: "expense",
  INCOME: "income",
  LIABILITY: "loan",
  ASSET: "asset",
  EQUITY: "capital",
};

type Account = { type: AccountType; systemKey: string | null; moneyKind: MoneyKind | null };

export function groupOf({ type, systemKey, moneyKind }: Account): AccountGroup {
  if (moneyKind) return "money";
  return systemKey ? (builtIn[systemKey as AccountKey] ?? "control") : own[type];
}

/** Where the money side and the other side of a voucher go. "in" means our money grows. */
export const voucherRules: Record<
  Exclude<VoucherType, "JOURNAL">,
  { money: "in" | "out"; other: AccountGroup[]; usual?: AccountKey }
> = {
  EXPENSE: { money: "out", other: ["expense"] },
  INCOME: { money: "in", other: ["income"] },
  TRANSFER: { money: "out", other: ["money"] },
  CAPITAL: { money: "in", other: ["capital"], usual: "capital" },
  DRAWING: { money: "out", other: ["drawing", "capital"], usual: "drawings" },
  LOAN: { money: "in", other: ["loan"], usual: "loans" },
  REPAYMENT: { money: "out", other: ["loan"], usual: "loans" },
  ASSET: { money: "out", other: ["asset"], usual: "fixedAssets" },
  OPENING: { money: "in", other: ["opening"], usual: "openingBalances" },
};

/** Everyday vouchers that accounts may post. The others need someone who may approve. */
export const everydayVouchers: VoucherType[] = ["EXPENSE", "INCOME", "TRANSFER"];

/** Groups with new accounts of the company's own, and the numbers they get. */
export const ownAccounts = {
  expense: { type: "EXPENSE", from: 6200, to: 6799 },
  income: { type: "INCOME", from: 4400, to: 4899 },
  loan: { type: "LIABILITY", from: 2510, to: 2999 },
  asset: { type: "ASSET", from: 1510, to: 1999 },
  capital: { type: "EQUITY", from: 3200, to: 3899 },
} as const satisfies Partial<Record<AccountGroup, { type: AccountType; from: number; to: number }>>;
