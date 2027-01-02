import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { isPlace, divisionList } from "../../config/districts.js";
import { prisma } from "../../lib/prisma.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser } from "../../testing/fixtures.js";
import { makeSheet, readRows } from "../../testing/sheets.js";

type Client = Awaited<ReturnType<typeof signInAs>>;

let company: Awaited<ReturnType<typeof createTestCompany>>;
let admin: Client;
let other: Client;
beforeAll(async () => {
  company = await createTestCompany("Dealers");
  admin = await signInAs(company.admin.email);
  other = await signInAs((await createTestCompany("Dealers 2")).admin.email);
});

const dealer = (extra: object = {}) => ({
  name: "Example Traders",
  mobile: "01700-000000",
  division: "dhaka",
  district: "gazipur",
  creditMode: "LIMITED",
  creditLimit: "100000",
  creditDays: 30,
  ...extra,
});
const create = async (extra: object = {}, client = admin) => {
  const res = await client.post("/dealers", dealer(extra));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { id: string; code: string };
};
const get = async (id: string) => (await admin.get(`/dealers/${id}`)).body.data;

it("knows the 8 divisions and 64 districts", () => {
  expect(divisionList).toHaveLength(8);
  const districts = divisionList.flatMap((division) => division.districts);
  expect(new Set(districts.map((district) => district.code)).size).toBe(64);
  expect(districts.every(({ en, bn }) => en && /[\u0980-\u09ff]/.test(bn))).toBe(true);
  expect(isPlace("dhaka", "sylhet")).toBe(false);
});

describe("dealers", () => {
  it("numbers codes by itself, skips one that was typed by hand, and refuses it twice", async () => {
    const first = await create();
    expect(first.code).toBe("D-0001");
    await create({ code: "d-0002" });
    expect((await create()).code).toBe("D-0003");
    const twice = await admin.post("/dealers", dealer({ code: "D-0001" }));
    expect(twice.body.error.code).toBe("CODE_TAKEN");
  });

  it("posts the opening due or advance and shows it as the balance", async () => {
    const due = await create({ openingBalance: "10000", openingDate: "2026-12-01" });
    const advance = await create({ openingBalance: "-2500.75", openingDate: "2026-12-01" });
    expect(await get(due.id)).toMatchObject({
      balance: "10000.00",
      opening: { amount: "10000.00", date: "2026-12-01" },
    });
    expect((await get(advance.id)).balance).toBe("-2500.75");
    expect((await get((await create()).id)).opening).toBeNull();

    expect((await admin.delete(`/dealers/${due.id}`)).body.error.code).toBe("IN_USE");
  });

  it("changes an opening balance only with a reason, and records it", async () => {
    const { id } = await create({ openingBalance: "500", openingDate: "2026-12-01" });
    const path = `/dealers/${id}/opening-balance`;
    const body = { amount: "800", date: "2026-12-01" };
    expect((await admin.post(path, body)).status).toBe(422);
    expect((await admin.post(path, { ...body, reason: "Typing mistake" })).status).toBe(204);
    expect((await get(id)).balance).toBe("800.00");
    const record = await prisma.auditLog.findFirstOrThrow({
      where: { action: "dealer.opening", targetId: id },
    });
    expect(record).toMatchObject({
      reason: "Typing mistake",
      before: { openingBalance: "500.00" },
      after: { openingBalance: "800.00" },
    });
  });

  it("keeps cash only, a zero limit and unlimited apart", async () => {
    for (const creditMode of ["CASH_ONLY", "LIMITED", "UNLIMITED"]) {
      const { id } = await create({ creditMode, creditLimit: "0" });
      expect(await get(id)).toMatchObject({ creditMode, creditLimit: "0.00" });
    }
  });

  it("hides dealers of another company", async () => {
    const { id } = await create();
    expect((await other.get(`/dealers/${id}`)).status).toBe(404);
    expect((await other.patch(`/dealers/${id}`, dealer())).status).toBe(404);
    expect((await other.delete(`/dealers/${id}`)).status).toBe(404);
    const opening = { amount: "1", date: "2026-12-01" };
    expect((await other.post(`/dealers/${id}/opening-balance`, opening)).status).toBe(404);
    expect((await admin.get("/dealers")).body.data).toBeDefined();
    expect((await other.get("/dealers")).body.meta.total).toBe(0);
    expect((await other.get("/dealers/summary")).body.data.totalDealers).toBe(0);
  });

  it("computes order total, paid, due and /dealers/summary excluding cancelled orders", async () => {
    const d = await create({ name: "Totals Check Dealer", creditMode: "UNLIMITED" });
    const unitId = (await admin.post("/masters/unit", { name: `U-${randomUUID().slice(0, 6)}` })).body.data.id;
    const item = (
      await admin.post("/products", {
        sku: `DL-${randomUUID().slice(0, 6)}`,
        name: "Dealer Test Product",
        type: "FINISHED_GOOD",
        unitId,
        defaultCost: "100",
        dealerPrice: "200",
        mrp: "250",
        minStock: "0",
      })
    ).body.data;
    const cash = (await admin.get("/money-accounts")).body.data[0].id;
    // Active order: 1,000 total, 400 paid -> 600 due
    const order = await admin.post("/orders", {
      id: randomUUID(),
      date: "2026-12-20",
      dealerId: d.id,
      lines: [{ itemId: item.id, unitId, quantity: "5", unitPrice: "200" }],
      payment: { amount: "400", method: "CASH", accountId: cash },
    });
    expect(order.status, JSON.stringify(order.body)).toBe(201);
    // Cancelled order: must be excluded from totals
    const cancelled = await admin.post("/orders", {
      id: randomUUID(),
      date: "2026-12-21",
      dealerId: d.id,
      lines: [{ itemId: item.id, unitId, quantity: "3", unitPrice: "200" }],
    });
    expect(cancelled.status).toBe(201);
    const cancelRes = await admin.post(`/orders/${cancelled.body.data.id}/cancel`, {
      reason: "Customer changed mind",
    });
    expect(cancelRes.status, JSON.stringify(cancelRes.body)).toBe(204);

    expect(await get(d.id)).toMatchObject({
      orderCount: 1,
      totalAmount: "1000.00",
      paidAmount: "400.00",
      dueAmount: "600.00",
    });
    const summary = (await admin.get(`/dealers/summary?search=${d.code}`)).body.data;
    expect(summary).toMatchObject({
      totalDealers: 1,
      dealersWithDueCount: 1,
      totalOrders: 1,
      totalAmount: "1000.00",
      totalPaid: "400.00",
      totalDue: "600.00",
      collectedPercent: "40.00",
    });
  });

  it.each([
    { district: "sylhet" },
    { division: "atlantis" },
    { creditLimit: "-5" },
    { creditMode: "FRIEND" },
    { salesExecutiveId: randomUUID() },
    { territoryId: randomUUID() },
  ])("refuses %o", async (wrong) => {
    expect((await admin.post("/dealers", dealer(wrong))).status).toBe(422);
  });
});

describe("a sales executive", () => {
  it("sees only assigned dealers: their own and those in their territories", async () => {
    const territoryId = (await admin.post("/masters/territory", { name: "North" })).body.data.id;
    const user = await createTestUser(company.company.id, "sales");
    const own = await create({ name: "Mine", salesExecutiveId: user.id });
    const near = await create({ name: "In my territory", territoryId });
    const far = await create({ name: "Somebody else's" });

    const client = await signInAs(user.email);
    const names = async () =>
      (await client.get("/dealers?pageSize=100")).body.data.map((row: { name: string }) => row.name);
    expect(await names()).toEqual(["Mine"]);

    const roleId = company.company.roles.find((role) => role.systemKey === "sales")!.id;
    const { name, email } = user;
    const body = { name, email, roleId, territoryIds: [territoryId] };
    expect((await admin.patch(`/users/${user.id}`, body)).status).toBe(204);
    expect(await names()).toEqual(["In my territory", "Mine"]);
    expect((await client.get(`/dealers/${own.id}`)).status).toBe(200);
    expect((await client.get(`/dealers/${near.id}`)).status).toBe(200);
    expect((await client.get(`/dealers/${far.id}`)).status).toBe(404);

    // Nothing but looking, unless the company allows more.
    expect((await client.post("/dealers", dealer())).status).toBe(403);
    expect((await client.get("/dealers/export")).status).toBe(403);
    expect((await admin.delete(`/masters/territory/${territoryId}`)).body.error.code).toBe("IN_USE");
  });
});

describe("import from Excel", () => {
  const upload = (path: string, file: Buffer) =>
    admin.upload("post", `/dealers/import${path}`, file, "application/octet-stream");

  it("reads places in both languages and posts opening balances", async () => {
    const file = await makeSheet([
      ["Code", "প্রতিষ্ঠানের নাম", "Mobile", "Division", "District", "Credit", "Opening balance", "Opening date"],
      ["IMP-1", "Import One", "01811-111111", "", "গাজীপুর", "Unlimited", 1500.25, new Date("2026-12-01")],
      ["IMP-2", "Import Two", "", "Sylhet", "Gazipur", "", "", ""],
      ["IMP-3", "Import Three", "", "Khulna", "", "শুধু নগদ", -300, "2026-12-01"],
    ]);
    const preview = (await upload("/preview", file)).body.data;
    expect(preview.rows.map((row: { status: string }) => row.status)).toEqual([
      "new",
      "invalid",
      "new",
    ]);
    expect((await upload("", file)).body.data).toEqual({ added: 2, skipped: 0, invalid: 1 });

    const rows = (await admin.get("/dealers?search=IMP-&sort=code")).body.data;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      division: "dhaka",
      district: "gazipur",
      creditMode: "UNLIMITED",
      balance: "1500.25",
    });
    expect(rows[1]).toMatchObject({ division: "khulna", creditMode: "CASH_ONLY", balance: "-300.00" });
    expect((await upload("", file)).body.data).toMatchObject({ added: 0, skipped: 2 });
    expect((await get(rows[0].id)).balance).toBe("1500.25");
  });

  it("exports names, not codes, in the chosen language", async () => {
    const res = await admin.download("/dealers/export?search=IMP-1&language=bn");
    const row = (await readRows(res.body)).at(-1)!;
    expect(row).toContain("গাজীপুর");
    expect(row).toContain(1500.25);
  });
});
