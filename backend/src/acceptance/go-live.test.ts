import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "../config/env.js";
import { addDays, today } from "../lib/dates.js";
import { Decimal } from "../lib/money.js";
import { prisma } from "../lib/prisma.js";
import { finishBackups } from "../modules/backups/run-backups.js";
import { figuresOf } from "../services/backup/dump.js";
import { signInAs } from "../testing/client.js";
import { createPlatformAdmin } from "../testing/fixtures.js";
import { createMarket, type Market } from "../testing/market.js";
import { makeSheet, readRows } from "../testing/sheets.js";

type Sheet = Parameters<typeof makeSheet>[0];

/** The last day in the old books. Everything after it is written in the new ones. */
const cutoff = addDays(today(), -1);

/** Made-up lists, as a company would bring them along. */
const sheets: Record<string, Sheet> = {
  products: [
    ["SKU", "Name", "Type", "Unit", "Category", "Cost", "Dealer price", "Minimum stock"],
    ["GO-RESIN", "Sample Resin", "Raw material", "Kilogram", "Chemicals", 160.25, 0, 100],
    ["GO-BKT-5L", "Sample Bucket", "Packaging", "Piece", "Packaging", 45, 0, 50],
    ["GO-COAT-5L", "Sample Coat", "Finished good", "Bucket", "Waterproofing", 850.5, 1200, 10],
    ["GO-GLUE", "Sample Glue", "Trading good", "Bag", "Adhesives", 310, 420.5, 20],
  ],
  dealers: [
    ["Code", "Business name", "Division", "District", "Credit", "Credit limit amount", "Credit days", "Opening balance", "Opening date"],
    ["GO-D1", "Go Traders", "Dhaka", "Gazipur", "Credit limit", 500000, 30, 125000.5, cutoff],
    ["GO-D2", "Go Hardware", "Khulna", "", "Unlimited", "", 30, -7500.25, cutoff],
    ["GO-D3", "Go Paint House", "", "", "Cash only", "", "", "", ""],
  ],
  suppliers: [
    ["Code", "Name", "Payment days", "Opening balance", "Opening date"],
    ["GO-S1", "Go Chemicals", 30, 64000, cutoff],
    ["GO-S2", "Go Packaging", 15, -2000, cutoff],
  ],
  employees: [
    ["Code", "Name", "Department", "Joining date"],
    ["GO-E1", "Sample Officer", "Sales", "2025-01-15"],
    ["GO-E2", "Sample Operator", "Factory", "2024-06-01"],
  ],
  inventory: [
    ["SKU", "Quantity", "Unit cost", "Date"],
    ["GO-RESIN", 600, 160.25, cutoff],
    ["GO-BKT-5L", 200, 45, cutoff],
    ["GO-COAT-5L", 40, 850.5, cutoff],
    ["GO-GLUE", 120, 310, cutoff],
  ],
};
const order = ["products", "dealers", "suppliers", "employees", "inventory"];
const openings = {
  dealers: "117500.25", // 125,000.50 - 7,500.25
  suppliers: "62000.00", // 64,000 - 2,000
  cash: "35000.00",
  bank: "250000.00",
};

let m: Market;
const agree = async (by = m.admin) => {
  const { checks } = await m.ok(by.get("/accounts/closing"));
  return checks.filter(({ agrees }: { agrees: boolean }) => !agrees);
};
const totalsOf = async (report: string, query = "") => {
  const res = await m.admin.get(`/reports/${report}?${query}`);
  expect(res.status, `${report}: ${JSON.stringify(res.body)}`).toBe(200);
  return res.body.meta.totals as Record<string, string>;
};
async function send(name: string, path = "") {
  const file = await makeSheet(sheets[name]!);
  return m.ok(m.admin.upload("post", `/${name}/import${path}`, file, "application/octet-stream") as never);
}
const count = (name: string) => sheets[name]!.length - 1;

beforeAll(async () => {
  m = await createMarket("Go live");
}, 60_000);
afterAll(async () => {
  await finishBackups();
  await rm(env.BACKUP_DIR, { recursive: true, force: true });
});

describe("AT-15: starting with what is in the old books", () => {
  it("previews every list without a mistake and without saving anything", async () => {
    const before = await figuresOf(prisma, m.companyId);
    for (const name of order.slice(0, 4)) {
      const { rows } = await send(name, "/preview");
      const wrong = rows.filter(({ status }: { status: string }) => status !== "new");
      expect(wrong, name).toEqual([]);
      expect(rows, name).toHaveLength(count(name));
    }
    expect(await figuresOf(prisma, m.companyId)).toEqual(before);
    expect(await prisma.item.count({ where: { companyId: m.companyId } })).toBe(0);
  });

  it("adds everything once, however often the same files are sent", async () => {
    for (const name of order) {
      expect(await send(name), name).toEqual({ added: count(name), skipped: 0, invalid: 0 });
    }
    for (const [accountId, amount] of [[m.cash, openings.cash], [m.bank, openings.bank]]) {
      const id = randomUUID();
      const body = { id, type: "OPENING", date: cutoff, title: "From the old books", amount, accountId };
      await m.ok(m.admin.post("/accounts/entries", body));
      await m.ok(m.admin.post(`/accounts/entries/${id}/approve`));
    }
    const before = await figuresOf(prisma, m.companyId);
    for (const name of order) {
      expect(await send(name), name).toEqual({ added: 0, skipped: count(name), invalid: 0 });
    }
    expect(await figuresOf(prisma, m.companyId)).toEqual(before);
  }, 30_000);

  it("has the same totals in the files, the lists, the reports, the dashboard and the books", async () => {
    const fromFile = sheets
      .inventory!.slice(1)
      .reduce((sum, [, quantity, cost]) => sum.plus(new Decimal(Number(quantity)).times(Number(cost))), new Decimal(0))
      .toFixed(2);
    const figures = await figuresOf(prisma, m.companyId);
    expect(figures).toMatchObject({
      stock: fromFile,
      dealers: openings.dealers,
      suppliers: openings.suppliers,
      money: "285000.00",
    });
    expect((await totalsOf("stock")).value).toBe(fromFile);
    expect(await m.balanceOf("receivables")).toBe("125000.50");
    expect(await m.balanceOf("dealerAdvances")).toBe("-7500.25");
    expect(await m.balanceOf("payables")).toBe("-64000.00");
    expect(await m.balanceOf("supplierAdvances")).toBe("2000.00");
    // What the company was worth on that day: what it has and is owed, less what it owes.
    const worth = new Decimal(fromFile).plus(openings.dealers).plus("285000").minus(openings.suppliers);
    expect(await m.balanceOf("openingBalances")).toBe(worth.negated().toFixed(2));
    const { dues } = await m.ok(m.admin.get("/dashboard"));
    expect(dues).toMatchObject({ due: "125000.50", advance: "7500.25" });
    // Nothing that was brought along is income of the new books.
    expect((await totalsOf("income-expense", `from=2020-01-01&to=${today()}`)).result).toBe("0.00");
    expect(await agree()).toEqual([]);
    await m.expectBooksToAgree();
  });

  it("can be closed on the last day of the old books, and then only goes forward", async () => {
    await m.ok(m.admin.post("/accounts/closing", { through: cutoff, reason: "Go-live" }));
    const [dealer] = await m.ok(m.admin.get("/dealers?search=GO-D3"));
    const late = await m.admin.post(`/dealers/${dealer.id}/opening-balance`, { amount: "10", date: cutoff });
    expect(late.body.error.code).toBe("PERIOD_CLOSED");
  });
});

describe("AT-15: a first day of work, and back from a backup", () => {
  it("still agrees after buying, making, selling, returning, collecting and paying", async () => {
    const itemOf = async (sku: string) =>
      prisma.item.findFirstOrThrow({ where: { companyId: m.companyId, sku } });
    const [resin, bucket, coat] = [await itemOf("GO-RESIN"), await itemOf("GO-BKT-5L"), await itemOf("GO-COAT-5L")];
    const [supplier] = await m.ok(m.admin.get("/suppliers?search=GO-S1"));
    const [dealer] = await m.ok(m.admin.get("/dealers?search=GO-D1"));

    const purchase = await m.approvedOrder(supplier.id, [m.lineOf(resin, "100", "170")]);
    const receipts = [await m.receive(purchase, ["60"]), await m.receive(purchase, ["40"])];
    await m.bill(supplier.id, receipts, "17000");
    const paid = { id: randomUUID(), supplierId: supplier.id, date: today(), amount: "20000", method: "BANK", accountId: m.bank, reference: "T-1" };
    await m.ok(m.accounts.post("/supplier-payments", paid));
    await m.ok(m.accounts.post(`/supplier-payments/${paid.id}/post`));

    const production = {
      id: randomUUID(),
      date: today(),
      outputItemId: coat.id,
      goodQuantity: "20",
      lines: [
        { itemId: resin.id, unitId: resin.unitId, quantity: "90" },
        { itemId: bucket.id, unitId: bucket.unitId, quantity: "20" },
      ],
    };
    await m.ok(m.store.post("/production", production));
    await m.ok(m.store.post(`/production/${production.id}/submit`));
    await m.ok(m.admin.post(`/production/${production.id}/approve`));

    const { id: invoiceId, lines } = await m.invoice(dealer.id, [m.sell(coat, "25")]);
    await m.sendBack({ id: invoiceId, lines }, [{ good: "2", damaged: "1" }]);
    await m.pay(dealer.id, "50000");
    expect(await m.stockOf(coat.id)).toMatchObject(["37.0000", expect.any(String)]); // 40 + 20 - 25 + 2. The damaged one is apart.
    // 125,000.50 + 30,000 sold - 3,600 returned - 50,000 collected
    expect(await m.balance(dealer.id)).toBe("101400.50");
    expect(await agree()).toEqual([]);
    await m.expectBooksToAgree();
  }, 60_000);

  it("comes back from a backup in a copy of its own, with every total the same", async () => {
    const platform = await signInAs((await createPlatformAdmin()).email);
    const { id: backupId } = await m.ok(m.admin.post("/backups"));
    await finishBackups();
    const figures = await figuresOf(prisma, m.companyId);
    const id = randomUUID();
    await m.ok(m.admin.post(`/backups/${backupId}/restore`, { id, reason: "Practice before go-live" }));
    await m.ok(platform.post(`/platform/restores/${id}/approve`));
    await finishBackups();
    const { data } = (await platform.get("/platform/restores")).body;
    const done = data.find((request: { id: string }) => request.id === id);
    expect(done, JSON.stringify(done)).toMatchObject({ status: "DONE", copy: { status: "SUSPENDED" } });

    expect(await figuresOf(prisma, done.copy.id)).toEqual(figures);
    // The company itself went on as if nothing happened.
    expect(await figuresOf(prisma, m.companyId)).toEqual(figures);
    expect(await agree()).toEqual([]);
    const sheet = await m.admin.download("/dealers/export");
    expect(JSON.stringify(await readRows(sheet.body as Buffer))).toContain("Go Traders");
  }, 60_000);
});
