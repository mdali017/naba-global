import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// Has to come first: it writes down where every router is mounted.
const listRoutes = await vi.hoisted(async () =>
  (await import("../testing/routes.js")).rememberRoutes(),
);
import { env } from "../config/env.js";
import { today } from "../lib/dates.js";
import { prisma } from "../lib/prisma.js";
import { finishBackups } from "../modules/backups/run-backups.js";
import { masterKinds } from "../modules/masters/masters.schema.js";
import { reports } from "../modules/reports/definitions/index.js";
import { apiRoutes } from "../routes.js";
import { dumpCompany } from "../services/backup/dump.js";
import { companyTables } from "../services/backup/tables.js";
import { fillCompany } from "../testing/business.js";
import { call, signInAs } from "../testing/client.js";
import { createTestCompany, createTestUser, testPassword, tinyPng } from "../testing/fixtures.js";
import { createMarket, type Market } from "../testing/market.js";
import { readRows } from "../testing/sheets.js";

type Client = Market["admin"];
type Method = Parameters<typeof call>[0];
type Sent = { method: "post" | "patch"; path: string; body: object };

/** Every address of the API, so one that is added later is tested here without anyone thinking of it. */
const routes = listRoutes(apiRoutes);
const ofCompany = routes.filter(({ path }) => !/^\/(platform|auth|health)/.test(path));
const nobody = "00000000-0000-4000-8000-000000000000";

let m: Market;
let stranger: Client;
let strangerId: string;
/** What was sent to fill the first company. */
const sent: Sent[] = [];
/** The id of every record the first company has. */
let ids: Set<string>;

const send = (client: Client, method: string, path: string, body: object = {}) => {
  if (method === "PUT") return client.upload("put", path, tinyPng);
  if (method === "POST" && path.endsWith("/files")) {
    return client.upload("post", `${path}?name=paper.png`, tinyPng);
  }
  return client[method.toLowerCase() as Method](path, body);
};
const uuid = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const idsIn = (value: unknown) => [...new Set(JSON.stringify(value ?? "").match(uuid))];

/** Everything a company has, line by line, without the log of what people did. */
const readAll = (companyId: string) =>
  prisma.$transaction(async (tx) => {
    const lines: string[] = [];
    let table = "";
    for await (const line of dumpCompany(tx, companyId, {})) {
      const entry = JSON.parse(line);
      table = entry.table ?? table;
      if (Array.isArray(entry) && table !== "audit_logs") lines.push(`${table} ${line}`);
    }
    return lines.sort();
  });

/** Up to three records of the first company that fit in the place of `:id`. */
async function recordsFor(path: string): Promise<string[]> {
  const where = { companyId: m.companyId };
  const pick = (rows: { id: string }[]) => rows.map(({ id }) => id).slice(0, 3);
  const listOf = async (list: string) => pick(await m.ok(m.admin.get(`${list}?pageSize=100`)));
  if (path.startsWith("/supplier-bills/open/")) return listOf("/suppliers");
  if (path.startsWith("/inventory/card/")) return listOf("/products");
  if (path.startsWith("/accounts/book/")) return pick(await prisma.journalLine.findMany({ where, take: 3 }));
  if (path.startsWith("/receivables/follow-ups/")) return pick(await prisma.followUp.findMany({ where, take: 3 }));
  return listOf(path.slice(0, path.indexOf("/:id")));
}

/** Fills in an address for each record, such as /orders/:id/files/:fileId. */
async function addressesOf(path: string) {
  if (path.includes(":kind")) {
    const rows = await prisma.masterValue.findMany({ where: { companyId: m.companyId } });
    return rows.map(({ id, kind }) => path.replace(":kind", kind.toLowerCase()).replace(":id", id));
  }
  const found = path.includes(":id") ? await recordsFor(path) : [nobody];
  const file = path.includes(":fileId")
    ? (await prisma.attachment.findFirstOrThrow({ where: { companyId: m.companyId } })).fileId
    : nobody;
  return found.map((id) => path.replace(":id", id).replace(":fileId", file));
}

/** What the web app would send to this address. */
function bodyFor(method: string, path: string) {
  const shape = (text: string) => text.replace(uuid, ":id");
  const wanted = shape(path);
  const money = { date: today(), method: "CASH", accountId: m.cash };
  const others: Record<string, object> = {
    "/roles/:id": { name: "Taken over", permissions: ["dashboard.view"] },
    "/money-accounts/:id": { name: "Taken over", kind: "CASH" },
    "/accounts/chart/:id": { name: "Taken over", group: "expense" },
    "/dealers/:id/opening-balance": { amount: "1", date: today() },
    "/suppliers/:id/opening-balance": { amount: "1", date: today() },
    "/production/:id/costs": { laborCost: "1", overheadCost: "0", scrapValue: "0", abnormalLoss: "0" },
    "/payments/:id/clear": { date: today() },
    "/commissions/:id/pay": money,
    "/backups/:id/restore": { id: randomUUID() },
  };
  const same = sent.find((request) => shape(request.path) === wanted && request.method === method.toLowerCase());
  // A change has the same fields as a new one.
  const made = sent.find((request) => `${shape(request.path)}/:id` === wanted);
  return { reason: "Test reason", ...(others[wanted] ?? (same ?? made)?.body) };
}

beforeAll(async () => {
  m = await createMarket("Access");
  for (const client of [m.admin, m.accounts, m.store]) {
    for (const method of ["post", "patch"] as const) {
      const original = client[method];
      client[method] = (path: string, body: object = {}) => {
        sent.push({ method, path, body });
        return original(path, body);
      };
    }
  }
  await fillCompany(m);
  await m.ok(m.admin.post("/settings/support", { hours: 24, reason: "Look at an invoice" }));
  await m.ok(m.admin.post("/backups"));
  await finishBackups();

  const other = await createTestCompany("Access 2");
  strangerId = other.company.id;
  stranger = await signInAs(other.admin.email);
  const found = await Promise.all(
    (await companyTables(prisma))
      .filter(({ columns }) => columns.some(({ name }) => name === "id"))
      .map(({ name }) =>
        prisma.$queryRawUnsafe<{ id: string }[]>(
          `SELECT id::text AS id FROM erp."${name}" WHERE company_id = $1::uuid`,
          m.companyId,
        ),
      ),
  );
  ids = new Set([m.companyId, ...found.flat().map(({ id }) => id)]);
}, 60_000);
afterAll(async () => {
  await finishBackups();
  await rm(env.BACKUP_DIR, { recursive: true, force: true });
});

describe("AT-01: two companies", () => {
  it("shows the second one nothing of the first, in any list or report", async () => {
    expect(ids.size).toBeGreaterThan(150);
    const day = today();
    const lists = ofCompany
      .filter(({ method, path }) => method === "GET" && !path.includes(":id") && !/export|template|logo/.test(path))
      .flatMap(({ path }) => {
        if (path === "/accounts/book") return [];
        if (path.includes(":key")) {
          return /pdf|setup/.test(path) ? [] : reports.map(({ key }) => path.replace(":key", key));
        }
        return path.includes(":kind") ? masterKinds.map((kind) => path.replace(":kind", kind)) : [path];
      });
    expect(lists.length).toBeGreaterThan(70);
    for (const path of lists) {
      const url = path.startsWith("/reports/") ? `${path}?from=2020-01-01&to=${day}` : path;
      const [theirs, own] = [await stranger.get(url), await m.admin.get(url)];
      expect(theirs.status, `${url}: ${JSON.stringify(theirs.body)}`).toBeLessThan(500);
      expect(theirs.status, url).toBe(own.status);
      expect(idsIn(theirs.body).filter((id) => ids.has(id)), url).toEqual([]);
    }
  }, 60_000);

  it("puts nothing of the first one in a sheet of the second", async () => {
    const sheets = ofCompany.filter(
      ({ method, path }) => method === "GET" && path.endsWith("/export") && !path.includes(":"),
    );
    expect(sheets.length).toBeGreaterThan(7);
    const names = /Example Dealer|Example Supplier|Test Person|Item [0-9a-f]|Glue 'extra'/;
    let seen = 0;
    for (const { path } of sheets) {
      const textOf = async (client: Client) => {
        const res = await client.download(path);
        expect(res.status, path).toBe(200);
        return JSON.stringify(await readRows(res.body as Buffer));
      };
      expect(await textOf(stranger), path).not.toMatch(names);
      // The same words are in the sheets of the company they belong to.
      if (names.test(await textOf(m.admin))) seen += 1;
    }
    expect(seen).toBeGreaterThan(6);
  }, 60_000);

  it("does not find, change, post, print or delete a record of the first one", async () => {
    const before = await readAll(m.companyId);
    const own = await readAll(strangerId);
    const answers: Record<string, string[]> = {};
    let tried = 0;
    for (const { method, path } of ofCompany.filter((route) => /:id|:fileId/.test(route.path))) {
      const addresses = await addressesOf(path);
      expect(addresses.length, `no record to try ${path} with`).toBeGreaterThan(0);
      const query = path.includes("/statement") ? `?from=${today()}&to=${today()}` : "";
      for (const address of addresses) {
        const res = await send(stranger, method, address + query, bodyFor(method, address));
        tried += 1;
        const code = `${res.status} ${res.body.error?.code}`;
        // What is open for a supplier that this company does not have: nothing.
        if (path === "/supplier-bills/open/:id") expect(res.body).toEqual({ data: [] });
        else if (code !== "404 NOT_FOUND") (answers[code] ??= []).push(`${method} ${path}`);
      }
    }
    expect(tried).toBeGreaterThan(300);
    expect(answers).toEqual({});
    expect(await readAll(m.companyId)).toEqual(before);
    expect(await readAll(strangerId)).toEqual(own);
  }, 120_000);

  it("cannot be mixed: a document of the second one takes no dealer, item or account of the first", async () => {
    const before = await readAll(m.companyId);
    const refused = new Set<string>();
    const others: string[] = [];
    for (const { path, body } of sent.filter((request) => request.method === "post" && !request.path.match(uuid))) {
      if (idsIn({ ...body, id: "" }).length === 0) continue;
      const res = await stranger.post(path, { ...body, id: randomUUID() });
      if (res.status >= 400 && res.status < 500) refused.add(path);
      else others.push(`${path}: ${res.status}`);
    }
    expect(others).toEqual([]);
    expect(refused.size).toBeGreaterThan(12);
    expect(await readAll(m.companyId)).toEqual(before);
    const text = (await readAll(strangerId)).join();
    expect([...ids].filter((id) => text.includes(id))).toEqual([]);
  }, 60_000);

  it("does not answer with a document of the first one when its id is sent again", async () => {
    // The id is how a document that is sent twice is recognised, so it must not reach across.
    const found = await createMarket("Access 3");
    const item = await found.goods("100");
    const [resin, coat] = [await found.item("RAW_MATERIAL"), await found.item("FINISHED_GOOD")];
    const [dealerId, supplierId] = [await found.dealer(), await found.supplier()];
    const { id: employeeId } = await found.ok(found.admin.post("/employees", { name: "Someone" }));
    const order = await found.approvedOrder(supplierId, [found.lineOf(item, "10", "5")]);
    const receiptId = await found.receive(order, ["4"]);
    const receipt = await found.ok(found.admin.get(`/goods-receipts/${receiptId}`));
    const sale = await found.order(dealerId, [found.sell(item, "5")]);
    const invoice = await found.invoice(dealerId, [found.sell(item, "5")]);
    const money = { date: today(), amount: "10", method: "CASH", accountId: found.cash };
    const own: Record<string, object> = {
      "/purchase-orders": { supplierId, date: today(), lines: [found.lineOf(item, "1", "1")] },
      "/goods-receipts": { orderId: order.id, date: today(), lines: [{ orderLineId: order.lines[0].id, accepted: "1" }] },
      "/purchase-returns": { receiptId, date: today(), reason: "Broken", lines: [{ receiptLineId: receipt.lines[0].id, quantity: "1" }] },
      "/supplier-bills": found.billBody(supplierId, [receiptId], "20"),
      "/supplier-payments": { ...money, supplierId },
      "/inventory/adjustments": { type: "COUNT", date: today(), reason: "Counted", lines: [{ itemId: item.id, quantity: "1" }] },
      "/production": { date: today(), outputItemId: coat.id, goodQuantity: "1", lines: [{ itemId: resin.id, unitId: resin.unitId, quantity: "1" }] },
      "/orders": { dealerId, date: today(), lines: [found.sell(item, "1")] },
      "/deliveries": found.deliveryBody(sale, ["1"]),
      "/sales-returns": { invoiceId: invoice.id, date: today(), reason: "Broken", lines: [{ invoiceLineId: invoice.lines[0].id, good: "1" }] },
      "/payments": found.paymentBody(dealerId, "10"),
      "/refunds": { ...money, dealerId, reason: "Asked for it" },
      "/salaries": { employeeId, month: today().slice(0, 7), payable: "10" },
      "/salary-payments": { ...money, employeeId },
      "/accounts/entries": { type: "CAPITAL", date: today(), title: "Own", amount: "10", accountId: found.cash },
    };
    const answers: string[] = [];
    for (const [path, body] of Object.entries(own)) {
      const { id } = sent.find((request) => request.path === path && request.method === "post")!.body as { id: string };
      const res = await found.admin.post(path, { ...body, id });
      answers.push(`${path}: ${res.status}`);
    }
    expect(answers).toEqual(Object.keys(own).map((path) => `${path}: 409`));
  }, 60_000);
});

describe("AT-02: who may do what", () => {
  it("needs a session for everything but signing in", async () => {
    const open: string[] = [];
    for (const { method, path } of routes) {
      const address = path.replace(":kind", "unit").replace(":key", "sales").replace(/:\w+/g, nobody);
      const res = await call(method.toLowerCase() as Method, address, {});
      if (res.status !== 401) open.push(`${method} ${path}`);
    }
    expect(open).toEqual([
      "GET /health",
      "POST /auth/login",
      "POST /auth/password-link",
      "POST /auth/set-password",
    ]);
  }, 30_000);

  it("lets a role with one permission do that one thing only", async () => {
    const { id: roleId } = await m.ok(
      m.admin.post("/roles", { name: "Only the dashboard", permissions: ["dashboard.view"] }),
    );
    const user = await createTestUser(m.companyId, "sales");
    await prisma.membership.updateMany({ where: { userId: user.id }, data: { roleId } });
    const client = await signInAs(user.email, testPassword);
    const allowed: string[] = [];
    for (const { method, path } of ofCompany) {
      const [address] = path.includes(":key") ? [path.replace(":key", "sales")] : await addressesOf(path);
      const res = await send(client, method, address!, bodyFor(method, address!));
      if (res.status !== 403) allowed.push(`${method} ${path}`);
    }
    expect(allowed).toEqual([
      "GET /dashboard",
      "GET /notifications",
      // Everyone sees the logo, and the names that the forms offer.
      "GET /settings/logo",
      "GET /masters/:kind",
    ]);
  }, 60_000);

  it("keeps the platform and the companies apart", async () => {
    for (const { method, path } of routes.filter((route) => route.path.startsWith("/platform"))) {
      const res = await send(m.admin, method, path.replace(":id", m.companyId), { reason: "Let me in" });
      expect(res.status, path).toBe(401);
    }
  });

  describe("a dealer of the sales executive, and one of someone else", () => {
    let hiddenIds: string[];
    beforeAll(async () => {
      const { id } = (await m.ok(m.sales.get("/auth/me"))).user;
      await prisma.dealer.updateMany({ where: { companyId: m.companyId }, data: { salesExecutiveId: id } });
      const dealerId = await m.dealer({ name: "Hidden Dealer", openingBalance: "777.77", openingDate: today() });
      const item = await m.goods("100", { stock: "20" });
      await prisma.item.update({ where: { id: item.id }, data: { taxCode: "STD" } });
      const invoice = await m.invoice(dealerId, [m.sell(item, "3")]);
      const back = await m.sendBack(invoice, [{ good: "1" }]);
      const paid = await m.pay(dealerId, "50");
      const { delivery, order } = await m.ok(m.admin.get(`/invoices/${invoice.id}`));
      hiddenIds = [dealerId, invoice.id, back, paid, delivery.id, order.id];
    });

    /** Every address that can be read, with a record in the place of its id. */
    async function readable() {
      const found: string[] = [];
      for (const { method, path } of ofCompany) {
        if (method !== "GET" || /export|template|logo|image|photo|pdf|mushak|fileId/.test(path)) continue;
        if (path === "/accounts/book") continue;
        const query = path.endsWith("/statement") ? `?from=${today()}&to=${today()}` : "";
        if (path.includes(":key")) found.push(...reports.map(({ key }) => path.replace(":key", key)));
        else if (path === "/masters/:kind") found.push("/masters/unit");
        else if (!path.includes(":")) found.push(path);
        else found.push(...(await addressesOf(path)).map((address) => address + query));
      }
      return found;
    }

    it("never sends cost or profit to sales and factory, in any answer", async () => {
      const restricted = /cost|profit|scrapValue|abnormalLoss|openValue|receiptsValue|^value$/i;
      const leaks = (value: unknown, at = ""): string[] => {
        if (Array.isArray(value)) return value.flatMap((entry) => leaks(entry, at));
        if (!value || typeof value !== "object") return [];
        return Object.entries(value).flatMap(([key, inside]) => [
          ...(restricted.test(key) && inside !== null ? [`${at}.${key}`] : []),
          ...leaks(inside, `${at}.${key}`),
        ]);
      };
      const addresses = await readable();
      const found = { admin: new Set<string>(), sales: new Set<string>(), store: new Set<string>() };
      const answered = { admin: 0, sales: 0, store: 0 };
      for (const who of ["admin", "sales", "store"] as const) {
        for (const address of addresses) {
          const res = await m[who].get(address);
          expect([200, 403, 404], `${who} ${address}`).toContain(res.status);
          if (res.status !== 200) continue;
          answered[who] += 1;
          for (const leak of leaks(res.body)) found[who].add(`${address.replace(uuid, ":id")}${leak}`);
        }
      }
      // The test looks at the right things: the owner does see them.
      expect(found.admin.size).toBeGreaterThan(20);
      expect(answered.sales).toBeGreaterThan(20);
      expect(answered.store).toBeGreaterThan(15);
      expect([...found.sales, ...found.store]).toEqual([]);
    }, 90_000);

    it("shows a sales executive nothing about dealers of someone else", async () => {
      const seen: string[] = [];
      for (const address of await readable()) {
        const res = await m.sales.get(address);
        if (res.status !== 200) continue;
        if (/Hidden Dealer|777\.77/.test(JSON.stringify(res.body))) seen.push(address);
        if (idsIn(res.body).some((id) => hiddenIds.includes(id))) seen.push(address);
      }
      expect(seen).toEqual([]);
      const [dealerId, invoiceId, returnId, paymentId, deliveryId, orderId] = hiddenIds;
      for (const address of [
        `/dealers/${dealerId}`,
        `/receivables/${dealerId}`,
        `/receivables/${dealerId}/statement?from=${today()}&to=${today()}`,
        `/invoices/${invoiceId}`,
        `/invoices/${invoiceId}/pdf`,
        `/sales-returns/${returnId}`,
        `/payments/${paymentId}`,
        `/payments/${paymentId}/pdf`,
        `/deliveries/${deliveryId}`,
        `/orders/${orderId}`,
      ]) {
        expect((await m.sales.get(address)).status, address).toBe(404);
        expect((await m.admin.get(address.replace("/pdf", ""))).status, address).toBe(200);
      }
    }, 60_000);
  });
});

describe("AT-13: nothing that was posted can be deleted", () => {
  it("has no address for it", () => {
    const deletable = routes.filter(({ method }) => method === "DELETE").map(({ path }) => path);
    const documents = /orders|deliveries|invoices|returns|payments|refunds|receipts|bills|adjustments|production|entries|salaries|commissions|journals|audit|backups/;
    // A paper that was added to a document can be taken away while the document is open.
    expect(deletable.filter((path) => documents.test(path) && !path.endsWith("/files/:fileId"))).toEqual([]);
  });
});
