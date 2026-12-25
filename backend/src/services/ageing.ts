import { Prisma } from "../generated/prisma/client.js";
import { today } from "../lib/dates.js";

/**
 * Open amounts per dealer or supplier, by how many days they are past their due date, in the
 * steps of the SRD. The one source for the page about dues, the reports and the dashboard.
 */
export function ageing(companyId: string, party: "dealer" | "supplier") {
  const [view, id] =
    party === "dealer"
      ? [Prisma.sql`erp.dealer_debts`, Prisma.sql`dealer_id`]
      : [Prisma.sql`erp.supplier_debts`, Prisma.sql`supplier_id`];
  return Prisma.sql`
    SELECT ${id} AS party_id, sum(open) AS due,
      coalesce(sum(open) FILTER (WHERE late > 0), 0) AS overdue,
      coalesce(sum(open) FILTER (WHERE late <= 0), 0) AS current,
      coalesce(sum(open) FILTER (WHERE late BETWEEN 1 AND 30), 0) AS days30,
      coalesce(sum(open) FILTER (WHERE late BETWEEN 31 AND 60), 0) AS days60,
      coalesce(sum(open) FILTER (WHERE late BETWEEN 61 AND 90), 0) AS days90,
      coalesce(sum(open) FILTER (WHERE late > 90), 0) AS older
    FROM (
      SELECT ${id}, open, ${today()}::date - due_date AS late
      FROM ${view} WHERE company_id = ${companyId}::uuid AND open > 0
    ) aged GROUP BY ${id}`;
}
