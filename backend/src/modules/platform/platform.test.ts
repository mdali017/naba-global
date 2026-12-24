import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "../../lib/dates.js";
import { prisma } from "../../lib/prisma.js";
import { call, signInAs } from "../../testing/client.js";
import {
  createPlatformAdmin,
  createTestCompany,
  createTestUser,
  tinyPng,
} from "../../testing/fixtures.js";

type Client = Awaited<ReturnType<typeof signInAs>>;

let platform: Client;
beforeAll(async () => {
  platform = await signInAs((await createPlatformAdmin()).email);
});

const newEmail = () => `${randomUUID()}@example.test`;
const terms = { planId: null, userLimit: null, paidUntil: null, graceDays: 15 };

/** Onboards a company through the console and signs its admin in. */
async function onboard(name: string, extra: object = {}) {
  const adminEmail = newEmail();
  const body = { name, adminName: "New Admin", adminEmail, ...terms, ...extra };
  const res = await platform.post("/platform/companies", body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const { id, passwordLink } = res.body.data;
  const password = "chosen-by-the-admin";
  await call("post", "/auth/set-password", { token: passwordLink.token, password });
  return { id: id as string, adminEmail, admin: await signInAs(adminEmail, password) };
}
const change = (id: string, name: string, extra: object) =>
  platform.patch(`/platform/companies/${id}`, { name, ...terms, ...extra });

describe("the platform", () => {
  it("is closed to every company user, and has no business data itself", async () => {
    const { company, admin } = await createTestCompany("Ordinary");
    const client = await signInAs(admin.email);
    for (const path of ["/companies", `/companies/${company.id}`, "/plans", "/activity", "/health"]) {
      expect((await client.get(`/platform${path}`)).status).toBe(401);
    }
    expect((await client.post(`/platform/companies/${company.id}/suspend`, { reason: "x x" })).status).toBe(401);

    for (const path of ["/users", "/dealers", "/products", "/settings/profile", "/audit-log"]) {
      expect((await platform.get(path)).status).toBe(401);
    }
    const me = (await platform.get("/auth/me")).body.data;
    expect(me).toMatchObject({ platform: true, permissions: [] });
  });

  it("brings in a second company without code: own logo, numbers and the same SKU, nothing shared", async () => {
    const naba = await onboard("First Maker");
    const other = await onboard("Second Trader");

    const add = async ({ admin }: typeof naba, name: string) => {
      const unitId = (await admin.post("/masters/unit", { name: "Bucket" })).body.data.id;
      const product = {
        sku: "SAME-SKU",
        name,
        type: "FINISHED_GOOD",
        unitId,
        dealerPrice: "100",
        mrp: "120",
        minStock: "0",
      };
      expect((await admin.post("/products", product)).status).toBe(201);
    };
    await add(naba, "Made by the first");
    await add(other, "Sold by the second");
    await naba.admin.upload("put", "/settings/logo", tinyPng);
    const format = { prefix: "ST-", digits: 6, nextNumber: 100 };
    await other.admin.patch("/settings/numbering/invoice", format);

    const names = async ({ admin }: typeof naba) =>
      (await admin.get("/products")).body.data.map((row: { name: string }) => row.name);
    expect(await names(naba)).toEqual(["Made by the first"]);
    expect(await names(other)).toEqual(["Sold by the second"]);
    expect((await naba.admin.get("/settings/logo")).status).toBe(200);
    expect((await other.admin.get("/settings/logo")).status).toBe(404);
    const invoice = async ({ admin }: typeof naba) =>
      (await admin.get("/settings/numbering")).body.data.find(
        (row: { type: string }) => row.type === "invoice",
      );
    expect(await invoice(naba)).toMatchObject({ prefix: "INV-", nextNumber: 1 });
    expect(await invoice(other)).toMatchObject(format);
  });

  it("gives an admin who never signed in a new link, and refuses an email in use", async () => {
    const adminEmail = newEmail();
    const body = { name: "Waiting", adminName: "Slow Admin", adminEmail, ...terms };
    const { id, passwordLink } = (await platform.post("/platform/companies", body)).body.data;
    const invite = { name: "Slow Admin", email: adminEmail };
    const again = await platform.post(`/platform/companies/${id}/invite`, invite);
    expect(again.status).toBe(201);
    expect((await call("post", "/auth/password-link", { token: passwordLink.token })).status).toBe(410);
    expect((await call("post", "/auth/password-link", { token: again.body.data.token })).status).toBe(200);

    const { adminEmail: taken } = await onboard("Owner of the email");
    const res = await platform.post(`/platform/companies/${id}/invite`, { ...invite, email: taken });
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });
});

describe("plans and limits", () => {
  it("stop more users than allowed, count invited ones, and let the company's own limit win", async () => {
    const plan = { name: `Small ${randomUUID()}`, userLimit: 2, disabledModules: [] };
    expect((await platform.post("/platform/plans", plan)).status).toBe(204);
    const list = (await platform.get("/platform/plans")).body.data;
    const planId = list.find((row: { name: string }) => row.name === plan.name).id;

    const { id, admin } = await onboard("Limited", { planId });
    const roles = (await admin.get("/roles")).body.data;
    const roleId = roles.find((role: { systemKey: string }) => role.systemKey === "sales").id;
    const add = () => admin.post("/users", { name: "Some Body", email: newEmail(), roleId });
    const first = await add();
    expect(first.status).toBe(201);
    expect((await add()).body.error.code).toBe("USER_LIMIT");

    await admin.post(`/users/${first.body.data.id}/deactivate`);
    expect((await add()).status).toBe(201);
    const back = await admin.post(`/users/${first.body.data.id}/activate`);
    expect(back.body.error.code).toBe("USER_LIMIT");

    expect((await change(id, "Limited", { planId, userLimit: 3 })).status).toBe(204);
    expect((await admin.post(`/users/${first.body.data.id}/activate`)).status).toBe(204);
    expect((await platform.delete(`/platform/plans/${planId}`)).body.error.code).toBe("IN_USE");
  });

  it("switch production off for a trading business, by plan or by its own choice", async () => {
    const plan = { name: `Trading ${randomUUID()}`, userLimit: null, disabledModules: ["production"] };
    await platform.post("/platform/plans", plan);
    const plans = (await platform.get("/platform/plans")).body.data;
    const planId = plans.find((row: { name: string }) => row.name === plan.name).id;
    const { admin } = await onboard("Trader", { planId });
    const permissions = async () => (await admin.get("/auth/me")).body.data.permissions as string[];

    expect((await permissions()).some((name) => name.startsWith("production."))).toBe(false);
    expect(await permissions()).toContain("employees.view");
    await admin.patch("/settings/modules", { hidden: ["employees"] });
    expect((await permissions()).some((name) => name.startsWith("employees."))).toBe(false);
    expect((await admin.get("/employees")).status).toBe(403);
    const modules = (await admin.get("/settings/modules")).body.data;
    expect(modules).toContainEqual({ module: "production", hidden: false, inPlan: false });
  });
});

describe("subscription", () => {
  it("works until the last grace day, then only allows reading, and never deletes anything", async () => {
    const { id, admin } = await onboard("Late payer");
    const unit = (name: string) => admin.post("/masters/unit", { name });
    const access = async () => (await admin.get("/auth/me")).body.data.access;

    await change(id, "Late payer", { paidUntil: today(), graceDays: 5 });
    expect(await access()).toBe("full");
    await change(id, "Late payer", { paidUntil: addDays(today(), -5), graceDays: 5 });
    expect(await access()).toBe("grace");
    expect((await unit("Grace unit")).status).toBe(201);

    await change(id, "Late payer", { paidUntil: addDays(today(), -6), graceDays: 5 });
    expect(await access()).toBe("readOnly");
    expect((await unit("Too late")).body.error.code).toBe("READ_ONLY");
    expect((await admin.get("/masters/unit")).body.data).toHaveLength(1);
    expect((await admin.download("/dealers/export")).status).toBe(200);

    await change(id, "Late payer", { paidUntil: addDays(today(), 30) });
    expect((await unit("Paid again")).status).toBe(201);
  });

  it("can be suspended with a reason and brought back with everything still there", async () => {
    const { id, admin, adminEmail } = await onboard("Suspended");
    await admin.post("/masters/unit", { name: "Kept" });
    expect((await platform.post(`/platform/companies/${id}/suspend`, {})).status).toBe(422);
    const reason = { reason: "Asked for by the owner" };
    expect((await platform.post(`/platform/companies/${id}/suspend`, reason)).status).toBe(204);
    expect((await admin.get("/masters/unit")).status).toBe(401);
    await expect(signInAs(adminEmail, "chosen-by-the-admin")).rejects.toThrow("403");

    await platform.post(`/platform/companies/${id}/activate`, reason);
    const back = await signInAs(adminEmail, "chosen-by-the-admin");
    expect((await back.get("/masters/unit")).body.data).toHaveLength(1);
    const record = await prisma.auditLog.findFirst({ where: { action: "platform.suspend", companyId: id } });
    expect(record?.reason).toBe("Asked for by the owner");
  });
});

describe("support access", () => {
  it("needs the company's permission, only allows looking, ends in time and is logged", async () => {
    const { id, admin } = await onboard("Needs help");
    await admin.post("/masters/unit", { name: "Bucket" });
    const helper = await signInAs((await createPlatformAdmin()).email);
    const open = () => helper.post(`/platform/companies/${id}/support`);
    expect((await open()).status).toBe(403);

    const permission = { reason: "Invoice looks wrong", hours: 2 };
    expect((await admin.post("/settings/support", permission)).status).toBe(204);
    expect((await open()).status).toBe(204);
    expect((await helper.get("/auth/me")).body.data).toMatchObject({
      isSupport: true,
      company: { name: "Needs help" },
    });
    expect((await helper.get("/masters/unit")).body.data).toHaveLength(1);
    expect((await helper.post("/masters/unit", { name: "X" })).body.error.code).toBe("READ_ONLY");
    expect((await helper.get("/dealers/export")).status).toBe(403);

    // Another platform admin does not get in with it by accident.
    expect((await platform.get("/masters/unit")).status).toBe(401);
    expect((await helper.post("/platform/support/close")).status).toBe(204);
    expect((await helper.get("/masters/unit")).status).toBe(401);

    await open();
    const [grant] = (await admin.get("/settings/support")).body.data;
    expect((await admin.post(`/settings/support/${grant.id}/revoke`)).status).toBe(204);
    expect((await helper.get("/masters/unit")).status).toBe(401);
    expect((await helper.get("/auth/me")).body.data.platform).toBe(true);
    expect((await open()).status).toBe(403);

    const log = (await admin.get("/audit-log?area=support")).body.data;
    expect(log.map((row: { action: string }) => row.action)).toEqual([
      "support.revoke",
      "support.open",
      "support.close",
      "support.open",
      "support.grant",
    ]);
  });

  it("cannot be granted for longer than three days or by just anyone", async () => {
    const { id, admin } = await onboard("Careful");
    const tooLong = { reason: "For ever please", hours: 73 };
    expect((await admin.post("/settings/support", tooLong)).status).toBe(422);
    const sales = await signInAs((await createTestUser(id, "sales")).email);
    expect((await sales.post("/settings/support", { ...tooLong, hours: 1 })).status).toBe(403);
  });
});

it("shows what the platform team did and that the service is healthy", async () => {
  const activity = (await platform.get("/platform/activity?pageSize=100")).body.data;
  const actions = new Set(activity.map((row: { action: string }) => row.action));
  for (const action of ["company.create", "platform.suspend", "platform.plan", "support.open"]) {
    expect(actions).toContain(action);
  }
  const health = (await platform.get("/platform/health")).body.data;
  expect(health.active).toBeGreaterThan(0);
  expect(health.databaseMs).toBeGreaterThanOrEqual(0);
});
