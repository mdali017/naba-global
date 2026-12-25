import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createApp } from "../app.js";
import { today } from "../lib/dates.js";
import { prisma } from "../lib/prisma.js";
import { companyTables } from "../services/backup/tables.js";
import { testPassword } from "../testing/fixtures.js";
import { createMarket, type Market } from "../testing/market.js";

/**
 * The target of the SRD: lists and actions answer within 2 seconds for 95 of 100 requests, with 30
 * people at work and 100,000 lines in the books. It measures time, so it only runs when asked for,
 * on its own and on a real Postgres. LOAD_TEST is the file that gets the times of every page:
 *
 *   LOAD_TEST=load.md TEST_DATABASE_URL=... npx vitest run src/acceptance/load.test.ts
 */
const people = 30;
const seconds = 25;
const copies = 2100;

/** These stay as they are. Everything else of the company is copied many times. */
const shared = [
  "accounts", "master_values", "roles", "memberships", "membership_territories", "locations",
  "company_profiles", "document_sequences", "sales_settings", "company_modules",
];

/** Copies everything that was bought and sold, each copy with ids, numbers and a day of its own. */
async function multiply(companyId: string) {
  const tables = (await companyTables(prisma)).filter(({ name }) => !shared.includes(name));
  const keys = ["number", "code", "sku", "invoice_number"];
  await prisma.$transaction(
    async (tx) => {
      // The rows are copies of rows that were checked already.
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.$executeRawUnsafe("CREATE TEMP TABLE copied (id uuid PRIMARY KEY) ON COMMIT DROP");
      for (const { name, columns } of tables) {
        if (!columns.some((column) => column.name === "id")) continue;
        await tx.$executeRawUnsafe(
          `INSERT INTO copied SELECT id FROM erp."${name}" WHERE company_id = '${companyId}' ON CONFLICT DO NOTHING`,
        );
      }
      for (const { name, columns } of tables) {
        const values = columns.map(({ name: column, type }) => {
          if (type === "uuid") {
            // A proper id, because the API checks them.
            const id = `overlay(overlay(md5("${column}"::text || k) placing '4' from 13) placing 'a' from 17)::uuid`;
            return `CASE WHEN "${column}" IN (SELECT id FROM copied) THEN ${id} ELSE "${column}" END`;
          }
          if (type === "date") return `"${column}" - k % 330`;
          return keys.includes(column) ? `"${column}" || '-' || k` : `"${column}"`;
        });
        const names = columns.map((column) => `"${column.name}"`).join(", ");
        await tx.$executeRawUnsafe(
          `INSERT INTO erp."${name}" (${names}) SELECT ${values.join(", ")}
           FROM (SELECT * FROM erp."${name}" WHERE company_id = '${companyId}') t, generate_series(1, ${copies}) k`,
        );
      }
    },
    { timeout: 120_000 },
  );
  await prisma.$executeRawUnsafe("ANALYZE");
}

describe.skipIf(!process.env.LOAD_TEST || inject("connections") === 1)("30 people at work", () => {
  let m: Market;
  let address: string;
  let server: ReturnType<ReturnType<typeof createApp>["listen"]>;
  const times: Record<string, number[]> = {};
  const failures: string[] = [];
  let lines = 0;

  beforeAll(async () => {
    m = await createMarket("Load");
    const supplierId = await m.supplier({ openingBalance: "1000", openingDate: today() });
    const dealerId = await m.dealer({ openingBalance: "500", openingDate: today() });
    const items = [await m.goods("100", { stock: "0" }), await m.goods("250", { stock: "0" })];
    for (const item of items) {
      const receipt = await m.buy(item, "500", "60", supplierId);
      await m.bill(supplierId, [receipt], "30000");
    }
    for (const quantity of ["5", "8", "3", "6"]) {
      const invoice = await m.invoice(dealerId, items.map((item) => m.sell(item, quantity)));
      if (quantity === "5") await m.sendBack(invoice, [{ good: "1" }, { good: "1" }]);
      await m.pay(dealerId, "400");
    }
    await multiply(m.companyId);
    const where = { companyId: m.companyId };
    lines = (await prisma.journalLine.count({ where })) + (await prisma.stockMovement.count({ where }));
    server = createApp().listen(0);
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  }, 180_000);
  afterAll(() => {
    server?.close();
    server?.closeAllConnections();
  });

  it(`answers 95 of 100 requests within 2 seconds`, async () => {
    const day = today();
    const headers = { Origin: "http://localhost:3000", "Content-Type": "application/json" };
    async function signIn(email: string) {
      const res = await fetch(`${address}/auth/login`, {
        method: "POST",
        headers,
        body: JSON.stringify({ email, password: testPassword }),
      });
      return res.headers.get("set-cookie")!.split(";")[0]!;
    }
    const cookie = await signIn(m.adminUser.email);
    const call = async (name: string, path: string, body?: object) => {
      const start = performance.now();
      const res = await fetch(address + path, {
        method: body ? "POST" : "GET",
        headers: { ...headers, Cookie: cookie },
        body: body && JSON.stringify(body),
      });
      const text = await res.text();
      (times[name] ??= []).push(performance.now() - start);
      if (!res.ok) failures.push(`${name} ${res.status} ${text.slice(0, 200)}`);
      return text ? JSON.parse(text).data : undefined;
    };
    const pick = <T>(rows: T[]) => rows[Math.floor(Math.random() * rows.length)]!;
    const where = { companyId: m.companyId };
    const dealers = await prisma.dealer.findMany({ where, select: { id: true }, take: 300 });
    const invoices = await prisma.invoice.findMany({ where, select: { id: true }, take: 300 });
    const items = await prisma.item.findMany({ where, select: { id: true, unitId: true }, take: 300 });

    /** What people do: mostly looking, and now and then something that is posted. */
    const work: (() => Promise<unknown>)[] = [
      () => call("dashboard", "/dashboard"),
      () => call("notifications", "/notifications"),
      () => call("dealers", `/dealers?page=${pick([1, 5, 40])}`),
      () => call("dealers, searched", "/dealers?search=Dealer"),
      () => call("dealer", `/dealers/${pick(dealers).id}`),
      () => call("dues", `/receivables?page=${pick([1, 10])}`),
      () => call("statement", `/receivables/${pick(dealers).id}/statement?from=2020-01-01&to=${day}`),
      () => call("products", `/products?page=${pick([1, 20])}`),
      () => call("stock", `/inventory?page=${pick([1, 20])}`),
      () => call("stock card", `/inventory/card/${pick(items).id}`),
      () => call("orders", "/orders"),
      () => call("invoices", `/invoices?page=${pick([1, 100])}`),
      () => call("invoice", `/invoices/${pick(invoices).id}`),
      () => call("payments", "/payments"),
      () => call("purchase orders", "/purchase-orders"),
      () => call("journals", "/accounts/journals"),
      () => call("bank book", `/accounts/book?accountId=${m.cash}&from=${day.slice(0, 7)}-01&to=${day}`),
      () => call("report: sales", `/reports/sales?from=${day.slice(0, 4)}-01-01&to=${day}`),
      () => call("report: profit", `/reports/profit-loss?from=${day.slice(0, 4)}-01-01&to=${day}`),
      () => call("report: stock", `/reports/stock?from=${day.slice(0, 7)}-01&to=${day}`),
      () => call("report: trial balance", "/reports/trial-balance"),
      async () => {
        const [dealer, item] = [pick(dealers), pick(items)];
        const id = randomUUID();
        const line = { itemId: item.id, unitId: item.unitId, quantity: "1" };
        await call("order: save", "/orders", { id, dealerId: dealer.id, date: day, lines: [line] });
        await call("order: submit", `/orders/${id}/submit`, {});
        await call("order: approve", `/orders/${id}/approve`, { overrideReason: "Load test" });
        const order = await call("order", `/orders/${id}`);
        if (!order) return;
        const delivery = randomUUID();
        const lines = [{ orderLineId: order.lines[0].id, quantity: "1" }];
        await call("delivery: save", "/deliveries", { id: delivery, orderId: id, date: day, lines });
        await call("delivery: post", `/deliveries/${delivery}/post`, {});
      },
      async () => {
        const body = m.paymentBody(pick(dealers).id, "50");
        await call("payment: save", "/payments", body);
        await call("payment: post", `/payments/${body.id}/post`, {});
      },
    ];

    const end = performance.now() + seconds * 1000;
    await Promise.all(
      Array.from({ length: people }, async (_, person) => {
        // Not all at the same moment, and with a short look at what came back.
        await new Promise((resolve) => setTimeout(resolve, person * 40));
        for (let turn = person; performance.now() < end; turn += 7) {
          await work[turn % work.length]!();
          await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 600));
        }
      }),
    );

    const at = (values: number[], share: number) =>
      Math.round(values[Math.min(values.length - 1, Math.floor(values.length * share))]!);
    const rows = Object.entries(times).map(([name, values]) => {
      values.sort((a, b) => a - b);
      return { name, count: values.length, half: at(values, 0.5), p95: at(values, 0.95), most: at(values, 1) };
    });
    const all = Object.values(times).flat().sort((a, b) => a - b);
    const table = [
      `${lines} lines, ${people} people, ${all.length} requests: p50 ${at(all, 0.5)} ms, p95 ${at(all, 0.95)} ms`,
      "",
      "| what | requests | p50 ms | p95 ms | slowest ms |",
      "|---|---|---|---|---|",
      ...rows
        .sort((a, b) => b.p95 - a.p95)
        .map(({ name, count, half, p95, most }) => `| ${[name, count, half, p95, most].join(" | ")} |`),
    ];
    writeFileSync(process.env.LOAD_TEST!, `${table.join("\n")}\n`);
    expect(failures).toEqual([]);
    expect(lines).toBeGreaterThan(100_000);
    expect(at(all, 0.95)).toBeLessThan(2000);
    // Every page on its own, too, so one slow page cannot hide behind the quick ones.
    expect(rows.filter(({ p95 }) => p95 > 2000)).toEqual([]);
  }, 120_000);
});
