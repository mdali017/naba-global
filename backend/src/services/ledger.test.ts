import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { toDate } from "../lib/dates.js";
import { allPermissions } from "../config/permissions.js";
import { prisma } from "../lib/prisma.js";
import type { AuthContext } from "../modules/auth/auth.repository.js";
import { createTestCompany } from "../testing/fixtures.js";
import {
  findOpening,
  type JournalInput,
  type JournalLineInput,
  partyBalances,
  postJournal,
  reverseJournal,
  setOpening,
} from "./ledger.service.js";

let actor: AuthContext;
let dealerId: string;
let supplierId: string;
beforeAll(async () => {
  const { company, admin } = await createTestCompany("Ledger");
  // Only what the ledger looks at.
  actor = {
    companyId: company.id,
    userId: admin.id,
    permissions: allPermissions,
  } as unknown as AuthContext;
  const party = { companyId: company.id, name: "Party", code: "1" };
  dealerId = (await prisma.dealer.create({ data: party })).id;
  supplierId = (await prisma.supplier.create({ data: party })).id;
});

const journal = (lines: JournalLineInput[], extra: Partial<JournalInput> = {}): JournalInput => ({
  date: "2026-12-24",
  sourceType: "test",
  sourceId: randomUUID(),
  event: "post",
  lines,
  ...extra,
});
const post = (input: JournalInput) => prisma.$transaction((tx) => postJournal(tx, actor, input));
const cashSale = (amount: string) => [
  { account: "cash", debit: amount },
  { account: "sales", credit: amount },
] satisfies JournalLineInput[];
const dealerBalance = async () =>
  (await partyBalances(prisma, actor.companyId, "dealer", [dealerId])).get(dealerId)?.toFixed(2);

describe("posting", () => {
  it("numbers journals and leaves out lines without an amount", async () => {
    const first = await post(journal([...cashSale("100.10"), { account: "outputTax", credit: 0 }]));
    const second = await post(journal(cashSale("5")));
    expect([first.number, second.number]).toEqual(["JV-00001", "JV-00002"]);
    expect(await prisma.journalLine.count({ where: { entryId: first.id } })).toBe(2);
  });

  it("refuses a journal that does not balance, in the code and in the database", async () => {
    const wrong = journal([
      { account: "cash", debit: "100" },
      { account: "sales", credit: "99.99" },
    ]);
    await expect(post(wrong)).rejects.toThrow("does not balance");

    const { id } = await post(journal(cashSale("1")));
    const account = await prisma.account.findFirstOrThrow({
      where: { companyId: actor.companyId, systemKey: "cash" },
    });
    const behindOurBack = prisma.journalLine.create({
      data: { companyId: actor.companyId, entryId: id, accountId: account.id, debit: "5" },
    });
    await expect(behindOurBack).rejects.toThrow(/does not balance/);
    const empty = prisma.journalEntry.create({
      data: {
        companyId: actor.companyId,
        number: "X",
        date: toDate("2026-12-24"),
        sourceType: "test",
        sourceId: randomUUID(),
        event: "post",
        postedBy: actor.userId,
      },
    });
    await expect(empty).rejects.toThrow(/does not balance/);
  });

  it("posts the same thing only once", async () => {
    const input = journal(cashSale("10"));
    await post(input);
    await expect(post(input)).rejects.toMatchObject({ code: "ALREADY_POSTED" });
  });

  it("cannot be edited or deleted", async () => {
    await expect(prisma.journalEntry.updateMany({ data: { description: "x" } })).rejects.toThrow(
      /append only/,
    );
    await expect(prisma.journalLine.deleteMany()).rejects.toThrow(/append only/);
  });

  it("refuses a closed period, but not the day after it", async () => {
    const { company, admin } = await createTestCompany("Closed books");
    const other = { companyId: company.id, userId: admin.id };
    await prisma.companyProfile.create({
      data: { companyId: company.id, booksClosedThrough: toDate("2026-11-30") },
    });
    const on = (date: string) =>
      prisma.$transaction((tx) => postJournal(tx, other, journal(cashSale("1"), { date })));
    await expect(on("2026-11-30")).rejects.toMatchObject({ code: "PERIOD_CLOSED" });
    await expect(on("2026-12-01")).resolves.toBeDefined();
  });
});

describe("reversing", () => {
  it("cancels the entry with one of its own, once", async () => {
    const { id } = await post(journal(cashSale("70")));
    const reverse = () =>
      prisma.$transaction((tx) =>
        reverseJournal(tx, actor, id, { date: "2026-12-24", reason: "Wrong amount" }),
      );
    const reversal = await reverse();
    const lines = await prisma.journalLine.findMany({
      where: { entryId: { in: [id, reversal.id] } },
    });
    const total = lines.reduce((sum, line) => sum.plus(line.debit).minus(line.credit), lines[0]!.debit.times(0));
    expect(total.isZero()).toBe(true);
    expect(lines).toHaveLength(4);

    await expect(reverse()).rejects.toMatchObject({ code: "ALREADY_REVERSED" });
    const undo = prisma.$transaction((tx) =>
      reverseJournal(tx, actor, reversal.id, { date: "2026-12-24", reason: "Again" }),
    );
    await expect(undo).rejects.toMatchObject({ code: "ALREADY_REVERSED" });
  });

  it("does not find another company's journal", async () => {
    const { id } = await post(journal(cashSale("1")));
    const { company, admin } = await createTestCompany("Nosy");
    const attempt = prisma.$transaction((tx) =>
      reverseJournal(tx, { companyId: company.id, userId: admin.id }, id, {
        date: "2026-12-24",
        reason: "Not mine",
      }),
    );
    await expect(attempt).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("dealer and supplier balances", () => {
  it("gives 35,000 for the SRD example: 10,000 + 50,000 - 20,000 - 5,000", async () => {
    await prisma.$transaction((tx) =>
      setOpening(tx, actor, {}, { type: "dealer", id: dealerId, name: "Party" }, { amount: "10000", date: "2026-12-01" }),
    );
    await post(journal([
      { account: "receivables", debit: "50000", dealerId },
      { account: "sales", credit: "50000" },
    ]));
    await post(journal([
      { account: "cash", debit: "20000" },
      { account: "receivables", credit: "20000", dealerId },
    ]));
    await post(journal([
      { account: "salesReturns", debit: "5000" },
      { account: "receivables", credit: "5000", dealerId },
    ]));
    expect(await dealerBalance()).toBe("35000.00");
  });

  it("corrects an opening balance by reversing it, and needs a reason for that", async () => {
    const set = (amount: string, reason?: string) =>
      prisma.$transaction((tx) =>
        setOpening(tx, actor, {}, { type: "dealer", id: dealerId, name: "Party" }, { amount, date: "2026-12-01", reason }),
      );
    await expect(set("12000")).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await set("-2000", "It was an advance");
    expect(await dealerBalance()).toBe("23000.00");
    expect(await findOpening(prisma, actor.companyId, "dealer", dealerId)).toMatchObject({
      amount: "-2000.00",
      date: "2026-12-01",
    });
    await set("0", "No opening balance after all");
    expect(await findOpening(prisma, actor.companyId, "dealer", dealerId)).toBeNull();
    expect(await dealerBalance()).toBe("25000.00");
  });

  it("counts what we owe a supplier as positive and an advance as negative", async () => {
    const balance = async () =>
      (await partyBalances(prisma, actor.companyId, "supplier", [supplierId]))
        .get(supplierId)
        ?.toFixed(2);
    const set = (amount: string, reason?: string) =>
      prisma.$transaction((tx) =>
        setOpening(tx, actor, {}, { type: "supplier", id: supplierId, name: "Party" }, { amount, date: "2026-12-01", reason }),
      );
    await set("7500.50");
    expect(await balance()).toBe("7500.50");
    await set("-300", "Paid in advance");
    expect(await balance()).toBe("-300.00");
  });
});
