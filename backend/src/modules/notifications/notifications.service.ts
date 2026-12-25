import type { Permission } from "../../config/permissions.js";
import { Prisma } from "../../generated/prisma/client.js";
import { today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { ageing } from "../../services/ageing.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { ownDealers } from "../dealers/dealers.repository.js";
import { countLowStock } from "../inventory/stock.service.js";

const { sql, raw } = Prisma;

type May = (...permissions: Permission[]) => boolean;
type Notice = {
  key: string;
  /** Who it is for: people who can do something about it. */
  isFor: (may: May) => boolean;
  /** Counts what the list has that the notice leads to. */
  count: (auth: AuthContext) => Prisma.Sql;
};

/** Documents that wait for someone. Those of dealers only as far as the user may see the dealer. */
const waiting =
  (table: string, statuses: string[], { ofDealers = false } = {}) =>
  (auth: AuthContext) => sql`
    SELECT count(*) FROM erp.${raw(table)} t
    WHERE t.company_id = ${auth.companyId}::uuid
      AND t.status IN (${raw(statuses.map((status) => `'${status}'`).join(", "))})
      ${ofDealers ? ownDealers(auth, sql`t.dealer_id`) : Prisma.empty}`;
const ofDealers = { ofDealers: true };

/** What needs attention, the most urgent first. */
const notices: Notice[] = [
  {
    key: "overdue",
    isFor: (may) => may("payments.view"),
    count: (auth) => sql`
      SELECT count(*) FROM (${ageing(auth.companyId, "dealer")}) o
      WHERE o.overdue > 0 ${ownDealers(auth, sql`o.party_id`)}`,
  },
  {
    key: "followUps",
    isFor: (may) => may("payments.view"),
    count: (auth) => sql`
      SELECT count(*) FROM erp.follow_ups t
      WHERE t.company_id = ${auth.companyId}::uuid AND t.done_at IS NULL
        AND t.next_date <= ${today()}::date ${ownDealers(auth, sql`t.dealer_id`)}`,
  },
  {
    key: "backup",
    isFor: (may) => may("settings.view"),
    // One, when the last backup went wrong.
    count: (auth) => sql`
      SELECT count(*) FROM (
        SELECT status FROM erp.backups
        WHERE company_id = ${auth.companyId}::uuid AND status <> 'RUNNING'
        ORDER BY started_at DESC LIMIT 1
      ) last WHERE last.status = 'FAILED'`,
  },
  { key: "lowStock", isFor: (may) => may("inventory.view"), count: countLowStock },
  {
    key: "orders",
    isFor: (may) => may("orders.view") && (may("orders.approve") || may("orders.create")),
    count: waiting("sales_orders", ["PENDING"], ofDealers),
  },
  {
    key: "deliveries",
    isFor: (may) => may("orders.view", "deliveries.create"),
    count: waiting("sales_orders", ["APPROVED", "PARTLY_DELIVERED"], ofDealers),
  },
  {
    key: "payments",
    isFor: (may) => may("payments.view", "payments.post"),
    count: waiting("dealer_payments", ["CLAIMED"], ofDealers),
  },
  {
    key: "cheques",
    isFor: (may) => may("payments.view"),
    count: waiting("dealer_payments", ["PENDING_CLEARANCE"], ofDealers),
  },
  {
    key: "returns",
    isFor: (may) => may("returns.view", "returns.approve"),
    count: waiting("sales_returns", ["PENDING"], ofDealers),
  },
  {
    key: "commissions",
    isFor: (may) => may("pricingRules.view", "pricingRules.approve"),
    count: waiting("commissions", ["REVIEWED"], ofDealers),
  },
  {
    key: "purchaseOrders",
    isFor: (may) => may("purchaseOrders.view", "purchaseOrders.approve"),
    count: waiting("purchase_orders", ["PENDING"]),
  },
  {
    key: "adjustments",
    isFor: (may) => may("inventory.view", "inventory.approve"),
    count: waiting("stock_adjustments", ["PENDING"]),
  },
  {
    key: "productions",
    isFor: (may) => may("production.view", "production.approve"),
    count: waiting("productions", ["PENDING"]),
  },
  {
    key: "vouchers",
    isFor: (may) => may("accounts.view", "accounts.post"),
    count: waiting("vouchers", ["PENDING"]),
  },
];

/**
 * What needs attention right now, worked out at the moment it is asked. Nothing is stored, so a
 * notice is gone as soon as the work is done, for everyone. One question to the database for all.
 */
export async function listNotices(auth: AuthContext) {
  const may: May = (...names) => names.every((name) => auth.permissions.includes(name));
  const mine = notices.filter(({ isFor }) => isFor(may));
  if (mine.length === 0) return [];
  const [counts] = await prisma.$queryRaw<Record<string, number>[]>`
    SELECT ${Prisma.join(
      mine.map(({ key, count }) => sql`(${count(auth)})::int AS ${raw(`"${key}"`)}`),
    )}`;
  return mine
    .map(({ key }) => ({ key, count: counts![key]! }))
    .filter(({ count }) => count > 0);
}
