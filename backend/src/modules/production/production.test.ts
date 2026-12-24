import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { createFactory, type Factory } from "../../testing/factory.js";

let f: Factory;
beforeAll(async () => {
  f = await createFactory("Production");
});
afterAll(() => f.expectBooksToAgree());

const codeOf = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
type Item = Awaited<ReturnType<Factory["item"]>>;

const use = (item: Item, quantity: string, extra = {}) => ({
  itemId: item.id,
  unitId: item.unitId,
  quantity,
  ...extra,
});
const noCosts = { laborCost: "0", overheadCost: "0", scrapValue: "0", abnormalLoss: "0" };
const body = (output: Item, goodQuantity: string, lines: object[], extra: object = {}) => ({
  id: randomUUID(),
  date: today(),
  outputItemId: output.id,
  goodQuantity,
  lines,
  ...extra,
});
const make = async (input: ReturnType<typeof body>) => {
  await f.ok(f.admin.post("/production", input));
  await f.ok(f.admin.post(`/production/${input.id}/submit`));
  return f.admin.post(`/production/${input.id}/approve`);
};
const get = (id: string, client = f.admin) => f.ok(client.get(`/production/${id}`) as never);

describe("the SRD example", () => {
  it("makes 10 units at 250 from 2,000 materials, 300 buckets and 200 labour", async () => {
    const [resin, bucket, output] = [await f.item(), await f.item("PACKAGING"), await f.item("FINISHED_GOOD")];
    await f.buy(resin, "100", "20");
    await f.buy(bucket, "10", "30");
    const labour = Number(await f.balanceOf("productionCosts"));
    const input = body(output, "10", [use(resin, "100"), use(bucket, "10")], {
      costs: { ...noCosts, laborCost: "200" },
    });
    await f.ok((await make(input)) as never);

    expect(await get(input.id)).toMatchObject({
      status: "POSTED",
      totalCost: "2500.00",
      unitCost: "250.000000",
    });
    expect(await f.stockOf(output.id)).toEqual(["10.0000", "2500.00"]);
    expect(await f.stockOf(resin.id)).toEqual(["0.0000", "0.00"]);
    expect(await f.stockOf(bucket.id)).toEqual(["0.0000", "0.00"]);
    expect(Number(await f.balanceOf("productionCosts")) - labour).toBe(-200);
  });

  it("is blocked when 10 buckets are needed and 9 are there, and nothing is taken", async () => {
    const [resin, bucket, output] = [await f.item(), await f.item("PACKAGING"), await f.item("FINISHED_GOOD")];
    await f.buy(resin, "100", "20");
    await f.buy(bucket, "9", "30");
    const input = body(output, "10", [use(resin, "100"), use(bucket, "10")]);
    const res = await make(input);
    expect(codeOf(res)).toBe("INSUFFICIENT_STOCK");
    expect(res.body.error.details).toMatchObject({ itemId: bucket.id, available: "9.0000" });
    expect(await f.stockOf(resin.id)).toEqual(["100.0000", "2000.00"]);
    expect(await f.stockOf(output.id)).toEqual(["0.0000", "0.00"]);
    const shown = await get(input.id);
    expect(shown.status).toBe("PENDING");
    expect(shown.lines.map((line: { isShort: boolean }) => line.isShort)).toEqual([false, true]);
  });
});

describe("costs", () => {
  it("take scrap and abnormal loss out of the output, usual waste stays in", async () => {
    const [resin, output] = [await f.item(), await f.item("FINISHED_GOOD")];
    await f.buy(resin, "100", "10");
    const [scrap, losses] = [Number(await f.balanceOf("scrap")), Number(await f.balanceOf("stockLosses"))];
    const input = body(output, "8", [use(resin, "100", { wasted: "5" })], {
      plannedQuantity: "10",
      damagedQuantity: "2",
      costs: { laborCost: "150", overheadCost: "50", scrapValue: "40", abnormalLoss: "160" },
    });
    await f.ok((await make(input)) as never);
    // 1000 + 150 + 50 - 40 - 160 = 1000 for the 8 good ones.
    expect(await get(input.id)).toMatchObject({ totalCost: "1000.00", unitCost: "125.000000" });
    expect(await f.stockOf(output.id)).toEqual(["8.0000", "1000.00"]);
    expect(Number(await f.balanceOf("scrap")) - scrap).toBe(40);
    expect(Number(await f.balanceOf("stockLosses")) - losses).toBe(160);
  });

  it("cannot go below zero", async () => {
    const [resin, output] = [await f.item(), await f.item("FINISHED_GOOD")];
    await f.buy(resin, "1", "10");
    const costs = { ...noCosts, scrapValue: "10.01" };
    const res = await make(body(output, "1", [use(resin, "1")], { costs }));
    expect(codeOf(res)).toBe("COST_BELOW_ZERO");
    expect(await f.stockOf(resin.id)).toEqual(["1.0000", "10.00"]);
  });

  it("are entered by an admin, never by the factory, who does not see them either", async () => {
    const [resin, output] = [await f.item(), await f.item("FINISHED_GOOD")];
    await f.buy(resin, "10", "43.21");
    const input = body(output, "1", [use(resin, "10")]);
    const costs = { ...noCosts, laborCost: "77.77" };
    expect((await f.store.post("/production", { ...input, costs })).status).toBe(403);
    await f.ok(f.store.post("/production", input));
    await f.ok(f.store.post(`/production/${input.id}/submit`));
    expect((await f.store.post(`/production/${input.id}/costs`, costs)).status).toBe(403);
    expect((await f.store.post(`/production/${input.id}/approve`)).status).toBe(403);
    await f.ok(f.admin.post(`/production/${input.id}/costs`, costs));
    await f.ok(f.admin.post(`/production/${input.id}/approve`));
    expect((await get(input.id)).totalCost).toBe("509.87");

    for (const path of ["/production", `/production/${input.id}`]) {
      const res = await f.store.get(path);
      expect(res.status).toBe(200);
      expect(res.text).not.toMatch(/ost"|"value"|509\.87|77\.77|43\.21/);
    }
    expect((await f.sales.get("/production")).status).toBe(403);
    expect((await f.accounts.get("/production")).status).toBe(403);
  });
});

describe("rules", () => {
  it("refuses zero output, wrong kinds of items and units, and more waste than use", async () => {
    const [resin, output] = [await f.item(), await f.item("FINISHED_GOOD")];
    for (const wrong of [
      body(output, "0", [use(resin, "1")]),
      body(output, "1", []),
      body(output, "1", [use(resin, "1"), use(resin, "1")]),
      body(output, "1", [use(resin, "1", { wasted: "2" })]),
      body(output, "1", [use(resin, "1", { unitId: randomUUID() })]),
      body(output, "1", [use(output, "1")]),
      body(resin, "1", [use(resin, "1")]),
    ]) {
      expect((await f.admin.post("/production", wrong)).status).toBe(422);
    }
  });

  it("posts once, and is saved once when sent twice", async () => {
    const [resin, output] = [await f.item(), await f.item("FINISHED_GOOD")];
    await f.buy(resin, "10", "1");
    const input = body(output, "1", [use(resin, "5")]);
    await f.ok((await make(input)) as never);
    expect((await f.ok(f.admin.post("/production", input))).id).toBe(input.id);
    expect(codeOf(await f.admin.post(`/production/${input.id}/approve`))).toBe("WRONG_STATUS");
    expect(await f.stockOf(resin.id)).toEqual(["5.0000", "5.00"]);
    expect(await prisma.stockMovement.count({ where: { sourceId: input.id } })).toBe(2);
  });

  it("is reversed as a whole while the output is untouched, and not after that", async () => {
    const [resin, output] = [await f.item(), await f.item("FINISHED_GOOD")];
    await f.buy(resin, "10", "3");
    const input = body(output, "4", [use(resin, "10")], { costs: { ...noCosts, laborCost: "10" } });
    await f.ok((await make(input)) as never);
    const reverse = (id: string) => f.admin.post(`/production/${id}/reverse`, { reason: "Wrong product" });
    await f.ok(reverse(input.id));
    expect(await f.stockOf(resin.id)).toEqual(["10.0000", "30.00"]);
    expect(await f.stockOf(output.id)).toEqual(["0.0000", "0.00"]);
    expect((await get(input.id)).status).toBe("REVERSED");
    expect(codeOf(await reverse(input.id))).toBe("WRONG_STATUS");

    const second = { ...input, id: randomUUID() };
    await f.ok((await make(second)) as never);
    const id = randomUUID();
    const lines = [{ itemId: output.id, quantity: "1" }];
    const writeOff = { id, type: "WRITE_OFF", date: today(), reason: "Fell over", lines };
    await f.ok(f.admin.post("/inventory/adjustments", writeOff));
    await f.ok(f.admin.post(`/inventory/adjustments/${id}/submit`));
    await f.ok(f.admin.post(`/inventory/adjustments/${id}/approve`));
    expect(codeOf(await reverse(second.id))).toBe("INSUFFICIENT_STOCK");
    expect((await get(second.id)).status).toBe("POSTED");
  });
});
