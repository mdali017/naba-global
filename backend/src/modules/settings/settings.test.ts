import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../lib/prisma.js";
import { takeNumber } from "../../services/sequence.service.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser, tinyPng } from "../../testing/fixtures.js";

type Company = Awaited<ReturnType<typeof createTestCompany>>;
type Client = Awaited<ReturnType<typeof signInAs>>;

let home: Company;
let other: Company;
let admin: Client;
let otherAdmin: Client;
let sales: Client;
beforeAll(async () => {
  home = await createTestCompany("Settings");
  other = await createTestCompany("Settings 2");
  admin = await signInAs(home.admin.email);
  otherAdmin = await signInAs(other.admin.email);
  sales = await signInAs((await createTestUser(home.company.id, "sales")).email);
});

const profile = {
  name: "Settings",
  address: "12 Test Road, Dhaka",
  phone: "+880 1700-000000",
  email: "office@example.test",
  website: "",
  bin: "000000000-0000",
  tin: null,
  financialYearStart: 7,
  invoiceTerms: "Goods once sold are not taken back.",
  documentFooter: "ধন্যবাদ",
};

describe("company profile", () => {
  it("starts empty, is saved with empty fields as null, and stays in its own company", async () => {
    const start = await admin.get("/settings/profile");
    expect(start.body.data).toMatchObject({ name: "Settings", address: null, financialYearStart: 7 });

    expect((await admin.patch("/settings/profile", profile)).status).toBe(204);
    const saved = await admin.get("/settings/profile");
    expect(saved.body.data).toMatchObject({ ...profile, website: null, logoId: null });
    const elsewhere = await otherAdmin.get("/settings/profile");
    expect(elsewhere.body.data).toMatchObject({ name: "Settings 2", address: null });

    const record = await prisma.auditLog.findFirstOrThrow({
      where: { companyId: home.company.id, action: "settings.profile" },
    });
    expect(record.before).toMatchObject({ address: null });
    expect(record.after).toMatchObject({ address: profile.address });
  });

  it.each([{ email: "nope" }, { phone: "call me" }, { financialYearStart: 13 }, { name: "" }])(
    "refuses %o",
    async (wrong) => {
      expect((await admin.patch("/settings/profile", { ...profile, ...wrong })).status).toBe(422);
    },
  );

  it("is closed to users without the permission", async () => {
    expect((await sales.get("/settings/profile")).status).toBe(403);
    expect((await sales.patch("/settings/profile", profile)).status).toBe(403);
    expect((await sales.upload("put", "/settings/logo", tinyPng)).status).toBe(403);
    expect((await sales.patch("/settings/numbering/invoice", {})).status).toBe(403);
    expect((await sales.post("/masters/unit", { name: "Box" })).status).toBe(403);
    expect((await sales.get("/audit-log")).status).toBe(403);
  });
});

describe("logo", () => {
  it("is shown to the whole company and to nobody else, and replaced without leftovers", async () => {
    expect((await admin.upload("put", "/settings/logo", tinyPng)).status).toBe(204);
    const shown = await sales.get("/settings/logo");
    expect(shown.status).toBe(200);
    expect(shown.get("Content-Type")).toBe("image/png");
    expect(shown.body).toEqual(tinyPng);
    expect((await otherAdmin.get("/settings/logo")).status).toBe(404);

    const first = (await sales.get("/auth/me")).body.data.company.logoId;
    await admin.upload("put", "/settings/logo", tinyPng);
    expect((await sales.get("/auth/me")).body.data.company.logoId).not.toBe(first);
    expect(await prisma.storedFile.count({ where: { companyId: home.company.id } })).toBe(1);

    expect((await admin.delete("/settings/logo")).status).toBe(204);
    expect((await sales.get("/settings/logo")).status).toBe(404);
    expect(await prisma.storedFile.count({ where: { companyId: home.company.id } })).toBe(0);
  });

  it("refuses anything that is not a picture, whatever it claims to be", async () => {
    const script = Buffer.from("<svg onload='alert(1)'/>");
    const res = await admin.upload("put", "/settings/logo", script, "image/png");
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe("FILE_NOT_ALLOWED");
    const large = Buffer.concat([tinyPng, Buffer.alloc(1_100_000)]);
    expect((await admin.upload("put", "/settings/logo", large)).status).toBe(413);
  });
});

describe("numbering", () => {
  const take = (companyId: string) => prisma.$transaction((tx) => takeNumber(tx, companyId, "invoice"));

  it("counts up without gaps, separately for each company", async () => {
    expect(await take(home.company.id)).toBe("INV-00001");
    await expect(
      prisma.$transaction(async (tx) => {
        await takeNumber(tx, home.company.id, "invoice");
        throw new Error("the invoice could not be saved");
      }),
    ).rejects.toThrow();
    expect(await take(home.company.id)).toBe("INV-00002");
    expect(await take(other.company.id)).toBe("INV-00001");
  });

  it("follows the company's own format and never goes back", async () => {
    const lower = { prefix: "NG-", digits: 6, nextNumber: 2 };
    const refused = await admin.patch("/settings/numbering/invoice", lower);
    expect(refused.body.error.code).toBe("NUMBER_TOO_LOW");

    const format = { prefix: "NG-", digits: 6, nextNumber: 500 };
    expect((await admin.patch("/settings/numbering/invoice", format)).status).toBe(204);
    expect(await take(home.company.id)).toBe("NG-000500");

    const list = (await admin.get("/settings/numbering")).body.data;
    expect(list).toContainEqual({ type: "invoice", ...format, nextNumber: 501 });
    expect(list).toContainEqual({ type: "order", prefix: "SO-", digits: 5, nextNumber: 1 });
  });

  it("refuses unknown documents and unsafe prefixes", async () => {
    const format = { prefix: "A/B", digits: 5, nextNumber: 1 };
    expect((await admin.patch("/settings/numbering/order", format)).status).toBe(422);
    const unknown = await admin.patch("/settings/numbering/x", { ...format, prefix: "" });
    expect(unknown.status).toBe(422);
  });
});

describe("lists", () => {
  it("keeps names unique per list and company, in any letter case", async () => {
    expect((await admin.post("/masters/unit", { name: "Litre" })).status).toBe(201);
    const twice = await admin.post("/masters/unit", { name: " litre " });
    expect(twice.body.error.code).toBe("NAME_TAKEN");
    expect((await admin.post("/masters/size", { name: "Litre" })).status).toBe(201);
    expect((await otherAdmin.post("/masters/unit", { name: "Litre" })).status).toBe(201);
  });

  it("can be read by everyone, changed, switched off and deleted", async () => {
    const id = (await admin.post("/masters/brand", { name: "Naba" })).body.data.id;
    const update = { name: "NABA", isActive: false };
    expect((await admin.patch(`/masters/brand/${id}`, update)).status).toBe(204);
    expect((await sales.get("/masters/brand")).body.data).toEqual([{ id, ...update }]);

    expect((await admin.delete(`/masters/unit/${id}`)).status).toBe(404);
    expect((await otherAdmin.patch(`/masters/brand/${id}`, update)).status).toBe(404);
    expect((await otherAdmin.delete(`/masters/brand/${id}`)).status).toBe(404);
    expect((await admin.delete(`/masters/brand/${id}`)).status).toBe(204);
    expect((await sales.get("/masters/brand")).body.data).toEqual([]);
  });

  it("refuses an unknown list", async () => {
    expect((await admin.get("/masters/password")).status).toBe(422);
  });
});

describe("audit log", () => {
  const list = async (query = "") => {
    const res = await admin.get(`/audit-log?pageSize=100${query}`);
    expect(res.status).toBe(200);
    return res.body.data as { action: string; actor: { name: string } | null; createdAt: string }[];
  };

  it("shows who did what, newest first, for this company only", async () => {
    const rows = await list();
    expect(rows.length).toBeGreaterThan(5);
    expect(rows[0]!.createdAt >= rows.at(-1)!.createdAt).toBe(true);
    const ids = await prisma.auditLog.count({ where: { companyId: home.company.id } });
    expect(rows.length).toBe(ids);
  });

  it("filters by area, person and day in Dhaka", async () => {
    const numbering = await list("&area=settings");
    expect(numbering.length).toBeGreaterThan(0);
    expect(numbering.every((row) => row.action.startsWith("settings."))).toBe(true);
    expect((await list(`&actorId=${home.admin.id}`)).every((row) => row.actor)).toBe(true);

    // 1 January 2025, half past midnight in Dhaka, is still the day before in UTC.
    await prisma.auditLog.create({
      data: {
        companyId: home.company.id,
        action: "test.night",
        targetType: "test",
        createdAt: new Date("2024-12-31T18:30:00Z"),
      },
    });
    const actions = (rows: { action: string }[]) => rows.map((row) => row.action);
    expect(actions(await list("&from=2025-01-01&to=2025-01-01"))).toEqual(["test.night"]);
    expect(await list("&from=2024-12-31&to=2024-12-31")).toEqual([]);
  });

  it("refuses dates and areas that make no sense", async () => {
    expect((await admin.get("/audit-log?from=2025-02-30")).status).toBe(422);
    expect((await admin.get("/audit-log?area=%25")).status).toBe(422);
  });
});
