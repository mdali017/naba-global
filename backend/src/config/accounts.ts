import type { AccountType, MoneyKind } from "../generated/prisma/enums.js";

type BuiltIn = { code: string; name: string; type: AccountType; moneyKind?: MoneyKind };

/** The chart of accounts every company starts with. The posting rules find accounts by their key. */
export const builtInAccounts = {
  cash: { code: "1000", name: "Cash", type: "ASSET", moneyKind: "CASH" },
  receivables: { code: "1100", name: "Dealer receivables", type: "ASSET" },
  rawMaterials: { code: "1200", name: "Stock: raw materials", type: "ASSET" },
  packaging: { code: "1210", name: "Stock: packaging", type: "ASSET" },
  finishedGoods: { code: "1220", name: "Stock: finished goods", type: "ASSET" },
  tradingGoods: { code: "1230", name: "Stock: trading goods", type: "ASSET" },
  scrap: { code: "1240", name: "Stock: scrap that can be sold", type: "ASSET" },
  supplierAdvances: { code: "1300", name: "Advances to suppliers", type: "ASSET" },
  employeeAdvances: { code: "1310", name: "Advances to employees", type: "ASSET" },
  fixedAssets: { code: "1500", name: "Fixed assets", type: "ASSET" },
  inputTax: { code: "1400", name: "Input VAT", type: "ASSET" },
  payables: { code: "2000", name: "Supplier payables", type: "LIABILITY" },
  receivedNotInvoiced: { code: "2010", name: "Goods received, not invoiced", type: "LIABILITY" },
  dealerAdvances: { code: "2100", name: "Advances from dealers", type: "LIABILITY" },
  commissionsPayable: { code: "2150", name: "Dealer commissions to settle", type: "LIABILITY" },
  salariesPayable: { code: "2160", name: "Salaries to pay", type: "LIABILITY" },
  loans: { code: "2500", name: "Loans", type: "LIABILITY" },
  outputTax: { code: "2200", name: "Output VAT", type: "LIABILITY" },
  capital: { code: "3000", name: "Owner's capital", type: "EQUITY" },
  drawings: { code: "3100", name: "Owner's drawings", type: "EQUITY" },
  openingBalances: { code: "3900", name: "Opening balances", type: "EQUITY" },
  sales: { code: "4000", name: "Sales", type: "INCOME" },
  salesReturns: { code: "4100", name: "Sales returns", type: "INCOME" },
  salesDiscounts: { code: "4200", name: "Sales discounts", type: "INCOME" },
  transportIncome: { code: "4300", name: "Transport charged to dealers", type: "INCOME" },
  otherIncome: { code: "4900", name: "Other income", type: "INCOME" },
  costOfSales: { code: "5000", name: "Cost of goods sold", type: "EXPENSE" },
  productionCosts: { code: "5100", name: "Labour and overhead put into production", type: "EXPENSE" },
  stockLosses: { code: "5200", name: "Stock losses and adjustments", type: "EXPENSE" },
  purchaseDifferences: { code: "5300", name: "Purchase price differences", type: "EXPENSE" },
  salaries: { code: "6000", name: "Salaries", type: "EXPENSE" },
  commissions: { code: "6100", name: "Dealer commissions", type: "EXPENSE" },
  financeCosts: { code: "6800", name: "Interest and bank charges", type: "EXPENSE" },
  otherExpenses: { code: "6900", name: "Other expenses", type: "EXPENSE" },
} satisfies Record<string, BuiltIn>;

export type AccountKey = keyof typeof builtInAccounts;

/** Stock of each kind of item has its own account. */
export const stockAccounts = {
  RAW_MATERIAL: "rawMaterials",
  PACKAGING: "packaging",
  FINISHED_GOOD: "finishedGoods",
  TRADING_GOOD: "tradingGoods",
} as const satisfies Record<string, AccountKey>;
