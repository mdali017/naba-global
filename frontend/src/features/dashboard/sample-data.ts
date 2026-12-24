import type { OrderStatus } from "@/components/shared/order-status-badge";

/** Made-up numbers to review the design. Replaced by the API in phase M4. */
export const monthlyTotals = [
  { month: "2026-07-01", sales: 1240000, collections: 980000 },
  { month: "2026-08-01", sales: 1385000, collections: 1210000 },
  { month: "2026-09-01", sales: 1190000, collections: 1265000 },
  { month: "2026-10-01", sales: 1520000, collections: 1340000 },
  { month: "2026-11-01", sales: 1705000, collections: 1480000 },
  { month: "2026-12-01", sales: 1845000, collections: 1610000 },
];

export const summary = {
  sales: 1845000,
  salesChange: 0.082,
  collections: 1610000,
  collectionsChange: 0.088,
  outstandingDue: 2435000,
  outstandingDueChange: 0.107,
  profit: 312000,
  profitChange: -0.021,
};

export const alerts = { lowStock: 4, overduePayments: 7, pendingOrders: 3, pendingCheques: 2 };

export const balances = {
  rawMaterials: 1120000,
  emptyBuckets: 186000,
  finishedGoods: 1475000,
  cash: 94000,
  bank: 862000,
};

export type RecentOrder = {
  number: string;
  dealer: string;
  date: string;
  amount: number;
  status: OrderStatus;
};

export const recentOrders: RecentOrder[] = [
  { number: "SO-0105", dealer: "Sample Dealer 05", date: "2026-12-23", amount: 84500, status: "pending" },
  { number: "SO-0104", dealer: "Sample Dealer 02", date: "2026-12-22", amount: 126000, status: "approved" },
  { number: "SO-0103", dealer: "Sample Dealer 11", date: "2026-12-21", amount: 58250, status: "partiallyDelivered" },
  { number: "SO-0102", dealer: "Sample Dealer 07", date: "2026-12-20", amount: 212400, status: "delivered" },
  { number: "SO-0101", dealer: "Sample Dealer 03", date: "2026-12-18", amount: 33900, status: "cancelled" },
];
