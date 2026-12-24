import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { createTestCompany, createTestItem } from "../testing/fixtures.js";
import type { Actor } from "./ledger.service.js";
import { itemStock, moveStock, type StockMove } from "./stock.service.js";

let actor: Actor;
beforeAll(async () => {
  const { company, admin } = await createTestCompany("Stock");
  actor = { companyId: company.id, userId: admin.id };
});

const newItem = async () => (await createTestItem(actor.companyId)).id;
const move = (moves: StockMove[], date = "2026-12-24") =>
  prisma.$transaction((tx) =>
    moveStock(tx, actor, { date, sourceType: "test", sourceId: randomUUID() }, moves),
  );
const receive = (itemId: string, quantity: string, value: string, date?: string) =>
  move([{ itemId, kind: "receipt", direction: "in", quantity, value }], date);
const issue = async (itemId: string, quantity: string, date?: string) => {
  const [value] = await move([{ itemId, kind: "delivery", direction: "out", quantity }], date);
  return value!.toFixed(2);
};
const stockOf = async (itemId: string) => {
  const stock = (await itemStock(prisma, actor.companyId, [itemId])).get(itemId)!;
  return [stock.quantity.toFixed(4), stock.value.toFixed(2)];
};

describe("weighted average cost", () => {
  it("follows the SRD example: 50 at 20 and 50 at 24 give 22, and 30 units cost 660", async () => {
    const itemId = await newItem();
    await receive(itemId, "50", "1000");
    await receive(itemId, "50", "1200");
    expect(await issue(itemId, "30")).toBe("660.00");
    expect(await stockOf(itemId)).toEqual(["70.0000", "1540.00"]);
  });

  it("leaves no value behind when the last unit goes", async () => {
    const itemId = await newItem();
    await receive(itemId, "3", "10");
    expect([await issue(itemId, "1"), await issue(itemId, "1"), await issue(itemId, "1")]).toEqual([
      "3.33",
      "3.34",
      "3.33",
    ]);
    expect(await stockOf(itemId)).toEqual(["0.0000", "0.00"]);
  });

  it("keeps small quantities exact", async () => {
    const itemId = await newItem();
    for (let i = 0; i < 10; i++) await receive(itemId, "0.1", "0.10");
    expect(await stockOf(itemId)).toEqual(["1.0000", "1.00"]);
  });
});

describe("limits", () => {
  it("never goes below zero, and saves nothing of a document that fails halfway", async () => {
    const [plenty, scarce] = [await newItem(), await newItem()];
    await receive(plenty, "100", "100");
    await receive(scarce, "9", "90");
    const production = move([
      { itemId: plenty, kind: "consumption", direction: "out", quantity: "10" },
      { itemId: scarce, kind: "consumption", direction: "out", quantity: "10" },
    ]);
    await expect(production).rejects.toMatchObject({
      code: "INSUFFICIENT_STOCK",
      details: { itemId: scarce, available: "9.0000" },
    });
    expect(await stockOf(plenty)).toEqual(["100.0000", "100.00"]);
  });

  it("does not touch reserved stock", async () => {
    const itemId = await newItem();
    await receive(itemId, "10", "100");
    await prisma.stockBalance.updateMany({ where: { itemId }, data: { reserved: "6" } });
    await expect(issue(itemId, "5")).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
    expect(await issue(itemId, "4")).toBe("40.00");
    const tooMuch = prisma.stockBalance.updateMany({ where: { itemId }, data: { reserved: "7" } });
    await expect(tooMuch).rejects.toThrow();
  });

  it("refuses a date before the last movement", async () => {
    const itemId = await newItem();
    await receive(itemId, "10", "100", "2026-12-20");
    await expect(issue(itemId, "1", "2026-12-19")).rejects.toMatchObject({ code: "BACKDATED" });
    expect(await issue(itemId, "1", "2026-12-20")).toBe("10.00");
  });

  it("keeps movements for good, and they add up to the balance", async () => {
    const itemId = await newItem();
    await receive(itemId, "7", "33.33");
    await issue(itemId, "2.5");
    const { _sum } = await prisma.stockMovement.aggregate({
      where: { itemId },
      _sum: { quantity: true, value: true },
    });
    expect([_sum.quantity!.toFixed(4), _sum.value!.toFixed(2)]).toEqual(await stockOf(itemId));
    await expect(prisma.stockMovement.deleteMany()).rejects.toThrow(/append only/);
  });
});
