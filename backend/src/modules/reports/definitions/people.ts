import { Prisma } from "../../../generated/prisma/client.js";
import { endOfDay, startOfDay } from "../../../lib/dates.js";
import { actionNames } from "../action-names.js";
import { amount, column, monthColumn, numberColumn, only, text } from "../parts.js";
import { defineReports } from "../report.types.js";

const { sql, empty } = Prisma;

const codeColumn = column("code", "Employee code", "কর্মচারী কোড", "text", {
  link: true,
  nowrap: true,
});
const employeeColumn = column("employee", "Employee", "কর্মচারী", "text", { width: 30 });

/** Steps that decide about something, for the log of approvals. */
const decisions = [
  "approve",
  "reject",
  "post",
  "reverse",
  "clear",
  "bounce",
  "accept",
  "override",
  "review",
  "credit",
  "pay",
  "close",
  "send_back",
  "cancel",
];

export const peopleReports = defineReports([
  {
    key: "employees",
    group: "people",
    title: text("Employees", "কর্মচারী"),
    needs: ["employees.view"],
    period: "now",
    columns: [
      codeColumn,
      employeeColumn,
      column("designation", "Designation", "পদবি", "text", { width: 24 }),
      column("department", "Department", "বিভাগ", "text", { width: 24 }),
      column("mobile", "Mobile", "মোবাইল"),
      column("joined", "Joined", "যোগদান", "date"),
      column("status", "Status", "অবস্থা", "text", {
        labels: { true: text("Active", "চালু"), false: text("Not active", "বন্ধ") },
      }),
    ],
    sort: () => ({ key: "employee", order: "asc" }),
    sql: (auth) => sql`
      SELECT p.code, p.name AS employee, g.name AS designation, t.name AS department, p.mobile,
        p.joining_date AS joined, p.is_active AS status, 'employee' AS link_type, p.id AS link_id
      FROM erp.employees p
      LEFT JOIN erp.master_values g ON g.company_id = p.company_id AND g.id = p.designation_id
      LEFT JOIN erp.master_values t ON t.company_id = p.company_id AND t.id = p.department_id
      WHERE p.company_id = ${auth.companyId}::uuid`,
  },
  {
    key: "salaries",
    group: "people",
    title: text("Salaries", "বেতন"),
    note: text(
      "Posted salaries of the months in this period, and what was paid of them until now.",
      "এই সময়ের মাসগুলোর পোস্ট করা বেতন, আর তার কত আজ পর্যন্ত দেওয়া হয়েছে।",
    ),
    needs: ["salaryPayments.view"],
    period: "range",
    filters: ["employeeId"],
    columns: [
      monthColumn,
      numberColumn,
      employeeColumn,
      amount("payable", "Salary", "বেতন"),
      amount("deduction", "Deduction", "কর্তন"),
      amount("advance", "Taken off the advance", "অগ্রিম থেকে কাটা"),
      amount("paid", "Paid", "দেওয়া হয়েছে"),
      amount("open", "Still to pay", "বাকি"),
    ],
    sort: () => ({ key: "month", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT month, number, employee, payable, deduction, advance, paid,
        payable - deduction - advance - paid AS open, 'salary' AS link_type, id AS link_id
      FROM (
        SELECT s.id, s.month, s.number, p.name AS employee, s.payable, s.deduction,
          s.advance_used AS advance,
          coalesce((SELECT sum(y.amount) FROM erp.salary_payments y
            WHERE y.company_id = s.company_id AND y.salary_id = s.id AND y.status = 'POSTED'), 0) AS paid
        FROM erp.salaries s
        JOIN erp.employees p ON p.company_id = s.company_id AND p.id = s.employee_id
        WHERE s.company_id = ${auth.companyId}::uuid AND s.status = 'POSTED'
          AND s.month BETWEEN date_trunc('month', ${query.from}::date)::date AND ${query.to}::date
          ${only(sql`p.id`, query.employeeId)}
      ) salaries`,
  },
  {
    key: "audit",
    group: "people",
    title: text("Who did what", "কে কী করেছেন"),
    needs: ["auditLog.view"],
    exportNeeds: "auditLog.export",
    period: "range",
    filters: ["actorId", "activity"],
    columns: [
      column("time", "Time", "সময়", "time"),
      column("person", "Person", "কে", "text", { width: 24 }),
      column("action", "Action", "কাজ", "text", { labels: actionNames, width: 34 }),
      column("target", "What", "কিসে", "text", { width: 30 }),
      column("reason", "Reason", "কারণ", "text", { width: 34 }),
    ],
    sort: () => ({ key: "time", order: "desc" }),
    sql: (auth, query) => sql`
      SELECT to_char(g.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS time,
        u.name AS person, g.action, coalesce(g.after ->> 'name', g.before ->> 'name') AS target,
        g.reason, NULL::text AS link_type, NULL::text AS link_id
      FROM erp.audit_logs g
      LEFT JOIN erp.users u ON u.id = g.actor_id
      WHERE g.company_id = ${auth.companyId}::uuid
        AND g.created_at >= ${startOfDay(query.from)} AND g.created_at < ${endOfDay(query.to)}
        ${only(sql`g.actor_id`, query.actorId)}
        ${query.activity === "decisions" ? sql`AND split_part(g.action, '.', 2) = ANY(${decisions})` : empty}`,
  },
]);
