import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../lib/prisma.js";
import { moveStock } from "../../services/stock.service.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser, tinyPng } from "../../testing/fixtures.js";
import { makeSheet, readRows } from "../../testing/sheets.js";

type Client = Awaited<ReturnType<typeof signInAs>>;

let company: Awaited<ReturnType<typeof createTestCompany>>;
let admin: Client;
let other: Client;
let sales: Client;
let unitId: string;
let boxId: string;
let listId: string;
const master = async (client: Client, kind: string, name: string) =>
  (await client.post(`/masters/${kind}`, { name })).body.data.id as string;

beforeAll(async () => {
  company = await createTestCompany("Products");
  admin = await signInAs(company.admin.email);
  other = await signInAs((await createTestCompany("Products 2")).admin.email);
  sales = await signInAs((await createTestUser(company.company.id, "sales")).email);
  unitId = await master(admin, "unit", "Bucket");
  boxId = await master(admin, "unit", "Carton");
  listId = await master(admin, "price_list", "Wholesale");
});

const product = (extra: object = {}) => ({
  sku: `SKU-${randomUUID().slice(0, 8)}`,
  name: "Roof coat 5L",
  type: "FINISHED_GOOD",
  unitId,
  defaultCost: "850.123456",
  dealerPrice: "1200.50",
  mrp: "1400",
  minStock: "20",
  ...extra,
});
const create = async (extra: object = {}) => {
  const body = product(extra);
  const res = await admin.post("/products", body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { ...body, id: res.body.data.id as string };
};
const get = async (id: string, client = admin) => (await client.get(`/products/${id}`)).body.data;

describe("products", () => {
  it("keeps SKUs unique in one company, in any letter case, but not across companies", async () => {
    const first = await create({ sku: "WP-5L" });
    const twice = await admin.post("/products", product({ sku: "wp-5l" }));
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe("SKU_TAKEN");

    const otherUnit = await master(other, "unit", "Bucket");
    const same = await other.post("/products", product({ sku: "WP-5L", unitId: otherUnit }));
    expect(same.status).toBe(201);
    expect((await other.get(`/products/${first.id}`)).status).toBe(404);
    expect((await other.patch(`/products/${first.id}`, product())).status).toBe(404);
    expect((await other.delete(`/products/${first.id}`)).status).toBe(404);
  });

  it("gives every variant its own price and stock", async () => {
    const [small, large] = [await create({ dealerPrice: "300" }), await create({ dealerPrice: "2200" })];
    await prisma.$transaction((tx) =>
      moveStock(
        tx,
        { companyId: company.company.id, userId: company.admin.id },
        { date: "2026-12-24", sourceType: "test", sourceId: randomUUID() },
        [{ itemId: small.id, kind: "opening", direction: "in", quantity: "12.5", value: "100" }],
      ),
    );
    expect(await get(small.id)).toMatchObject({
      dealerPrice: "300.00",
      stock: { quantity: "12.5000", reserved: "0.0000", available: "12.5000" },
    });
    expect(await get(large.id)).toMatchObject({
      dealerPrice: "2200.00",
      stock: { quantity: "0.0000" },
    });
  });

  it("keeps the exact cost, other units and list prices", async () => {
    const { id } = await create({
      units: [{ unitId: boxId, factor: "4" }],
      listPrices: [{ listId, price: "1100" }],
    });
    expect(await get(id)).toMatchObject({
      defaultCost: "850.123456",
      units: [{ unit: { name: "Carton" }, factor: "4.000000" }],
      listPrices: [{ list: { name: "Wholesale" }, price: "1100.00" }],
    });
  });

  it("never sends the cost to sales, and shows them only what can be sold", async () => {
    const finished = await create({ name: "Cost check" });
    const raw = await create({ type: "RAW_MATERIAL", name: "Cost check raw" });

    const list = await sales.get("/products?search=cost%20check");
    expect(list.body.data.map((row: { id: string }) => row.id)).toEqual([finished.id]);
    expect((await sales.get(`/products/${raw.id}`)).status).toBe(404);
    const texts = [
      list.text,
      (await sales.get(`/products/${finished.id}`)).text,
      (await sales.get(`/products/${finished.id}/prices`)).text,
    ];
    for (const text of texts) expect(text).not.toMatch(/850\.12|defaultCost|COST/);
    expect((await sales.post("/products", product())).status).toBe(403);
    expect((await sales.get("/products/export")).status).toBe(403);

    const salesSummary = (await sales.get("/products/summary?search=cost%20check")).body.data;
    expect(salesSummary.totalProducts).toBe(1);
    expect(salesSummary.totalCostValue).toBeUndefined();
    expect(salesSummary.expectedProfit).toBeUndefined();
  });

  it("computes accurate server-side /products/summary totals matching filters", async () => {
    const sku = `SUM-${randomUUID().slice(0, 6)}`;
    const item = await create({
      sku,
      name: `Summary ${sku}`,
      defaultCost: "1800",
      dealerPrice: "2400",
      minStock: "5",
    });
    await prisma.$transaction((tx) =>
      moveStock(
        tx,
        { companyId: company.company.id, userId: company.admin.id },
        { date: "2026-12-24", sourceType: "test", sourceId: randomUUID() },
        [{ itemId: item.id, kind: "opening", direction: "in", quantity: "10", value: "18000" }],
      ),
    );
    const res = await admin.get(`/products/summary?search=${sku}&type=FINISHED_GOOD`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      totalProducts: 1,
      activeCount: 1,
      inactiveCount: 0,
      inStockCount: 1,
      outOfStockCount: 0,
      lowStockCount: 0,
      totalCostValue: "18000.00",
      dealerStockValue: "24000.00",
      expectedProfit: "6000.00",
    });

    // Raw material with cost 100 and dealerPrice 0 adds to totalCostValue without skewing expectedProfit.
    const raw = await create({
      sku: `RAW-${randomUUID().slice(0, 6)}`,
      name: `Summary Raw ${sku}`,
      type: "RAW_MATERIAL",
      defaultCost: "100",
      dealerPrice: "0",
    });
    await prisma.$transaction((tx) =>
      moveStock(
        tx,
        { companyId: company.company.id, userId: company.admin.id },
        { date: "2026-12-24", sourceType: "test", sourceId: randomUUID() },
        [{ itemId: raw.id, kind: "opening", direction: "in", quantity: "5", value: "500" }],
      ),
    );
    const mixed = (await admin.get(`/products/summary?search=${sku}`)).body.data;
    expect(mixed).toMatchObject({
      totalCostValue: "18500.00",
      dealerStockValue: "24000.00",
      expectedProfit: "6000.00",
    });
  });

  it("writes a price history and leaves unchanged prices out", async () => {
    const item = await create();
    const { id, ...body } = item;
    await admin.patch(`/products/${id}`, { ...body, dealerPrice: "1300" });
    await admin.patch(`/products/${id}`, { ...body, dealerPrice: "1300.00", name: "Renamed" });
    const rows = (await admin.get(`/products/${id}/prices`)).body.data;
    const dealer = rows.filter((row: { kind: string }) => row.kind === "DEALER");
    expect(dealer.map((row: { price: string }) => row.price)).toEqual(["1300.00", "1200.50"]);
    expect(rows).toHaveLength(4);
  });

  it("fixes the unit and type once stock has moved", async () => {
    const { id, ...body } = await create();
    expect((await admin.patch(`/products/${id}`, { ...body, unitId: boxId })).status).toBe(204);
    await prisma.$transaction((tx) =>
      moveStock(
        tx,
        { companyId: company.company.id, userId: company.admin.id },
        { date: "2026-12-24", sourceType: "test", sourceId: randomUUID() },
        [{ itemId: id, kind: "opening", direction: "in", quantity: "1", value: "1" }],
      ),
    );
    const res = await admin.patch(`/products/${id}`, { ...body, unitId });
    expect(res.body.error.code).toBe("ITEM_HAS_STOCK");
    expect((await admin.delete(`/products/${id}`)).body.error.code).toBe("IN_USE");
  });

  it("deletes an unused product together with its picture", async () => {
    const { id } = await create();
    expect((await admin.upload("put", `/products/${id}/image`, tinyPng)).status).toBe(204);
    expect((await sales.get(`/products/${id}/image`)).body).toEqual(tinyPng);
    expect((await other.get(`/products/${id}/image`)).status).toBe(404);
    const { imageId } = await get(id);
    expect((await admin.delete(`/products/${id}`)).status).toBe(204);
    expect(await prisma.storedFile.count({ where: { id: imageId } })).toBe(0);
  });

  it.each([
    { dealerPrice: "-1" },
    { dealerPrice: "1.234" },
    { dealerPrice: 12 },
    { type: "SERVICE" },
    { unitId: randomUUID() },
    { units: [{ unitId: randomUUID(), factor: "0" }] },
  ])("refuses %o", async (wrong) => {
    expect((await admin.post("/products", product(wrong))).status).toBe(422);
  });

  it("does not accept an entry of the wrong list, such as a unit as category", async () => {
    expect((await admin.post("/products", product({ categoryId: unitId }))).status).toBe(422);
  });
});

describe("import from Excel", () => {
  const head = ["SKU *", "Name *", "Type *", "Unit *", "Category", "Dealer price"];
  const upload = (client: Client, path: string, file: Buffer) =>
    client.upload("post", `/products/import${path}`, file, "application/octet-stream");

  it("shows what would happen, saves it once, and adds nothing the second time", async () => {
    await create({ sku: "OLD-1" });
    const file = await makeSheet([
      head,
      ["NEW-1", "Tile glue", "Finished good", "bucket", "Adhesives", 450.5],
      ["new-1", "Repeated", "Finished good", "Bucket", "", 1],
      ["OLD-1", "Known already", "কাঁচামাল", "Bucket", "", 1],
      ["NEW-2", "", "Finished good", "Bucket", "", "abc"],
      ["NEW-3", "Wrong price", "Something", "Bucket", "", "abc"],
      ["=NEW-4", "Sand", "raw_material", "Kilogram", "Adhesives", ""],
    ]);

    const before = await prisma.item.count({ where: { companyId: company.company.id } });
    const preview = (await upload(admin, "/preview", file)).body.data;
    expect(preview.rows.map((row: { status: string }) => row.status)).toEqual([
      "new",
      "invalid",
      "exists",
      "invalid",
      "invalid",
      "new",
    ]);
    expect(preview.rows[1].errors).toEqual([{ column: "sku", problem: "repeated" }]);
    expect(preview.rows[3].errors).toEqual([{ column: "name", problem: "required" }]);
    expect(preview.rows[4].errors.map((error: { column: string }) => error.column).sort()).toEqual([
      "dealerPrice",
      "type",
    ]);
    expect(preview.newMasters.map((entry: { name: string }) => entry.name).sort()).toEqual([
      "Adhesives",
      "Kilogram",
    ]);
    expect(await prisma.item.count({ where: { companyId: company.company.id } })).toBe(before);

    expect((await upload(admin, "", file)).body.data).toEqual({ added: 2, skipped: 1, invalid: 3 });
    const [glue] = (await admin.get("/products?search=tile%20glue")).body.data;
    expect(glue).toMatchObject({ dealerPrice: "450.50", category: { name: "Adhesives" } });
    expect((await upload(admin, "", file)).body.data).toEqual({ added: 0, skipped: 3, invalid: 3 });
  });

  it("offers a template that can be imported as it is", async () => {
    const template = await admin.download("/products/import/template?language=bn");
    expect(template.status).toBe(200);
    expect((await readRows(template.body))[0]![0]).toBe("এসকেইউ *");
    const preview = (await upload(admin, "/preview", template.body)).body.data;
    expect(preview.rows.map((row: { status: string }) => row.status)).toEqual(["new"]);
  });

  it("refuses files that are not the template", async () => {
    for (const file of [Buffer.from("not excel"), await makeSheet([["Something", "Else"]])]) {
      const res = await upload(admin, "/preview", file);
      expect(res.body.error.code).toBe("FILE_NOT_READABLE");
    }
    expect((await upload(sales, "", await makeSheet([head]))).status).toBe(403);
  });
});

describe("export to Excel", () => {
  it("follows the filters, disarms formulas and is recorded", async () => {
    await create({ name: "=1+1 Export me", sku: "EXP-1" });
    const res = await admin.download("/products/export?search=EXP-1");
    expect(res.get("Content-Disposition")).toContain("products.xlsx");
    const rows = await readRows(res.body);
    expect(rows[0]).toEqual(["Products"]);
    expect(rows.at(-1)!.slice(0, 2)).toEqual(["EXP-1", "'=1+1 Export me"]);
    expect(rows.at(-1)).toContain(1200.5);
    const record = await prisma.auditLog.findFirst({
      where: { companyId: company.company.id, action: "export.list" },
    });
    expect(record?.after).toMatchObject({ list: "products", count: 1 });
  });
});
