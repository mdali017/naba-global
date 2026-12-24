import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { createTestCompany, createTestUser, testPassword } from "../../testing/fixtures.js";

const app = createApp();
const api = "/api/v1";

const post = (path: string, cookie = "") =>
  request(app).post(`${api}${path}`).set({ Origin: "http://localhost:3000", Cookie: cookie });
const get = (path: string, cookie = "") => request(app).get(`${api}${path}`).set("Cookie", cookie);
const signIn = (email: string, password = testPassword) =>
  post("/auth/login").send({ email, password });

async function sessionCookie(email: string) {
  const res = await signIn(email);
  expect(res.status).toBe(204);
  return res.get("Set-Cookie")![0]!.split(";")[0]!;
}

let company: Awaited<ReturnType<typeof createTestCompany>>;
beforeAll(async () => {
  company = await createTestCompany("First Company");
});

describe("signing in", () => {
  it("sets a cookie that scripts cannot read and stores only its hash", async () => {
    const res = await signIn(company.admin.email);
    const [cookie] = res.get("Set-Cookie")!;

    expect(res.status).toBe(204);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);

    const token = cookie!.split(";")[0]!.split("=")[1]!;
    const sessions = await prisma.session.findMany({ where: { userId: company.admin.id } });
    expect(sessions.length).toBeGreaterThan(0);
    expect(JSON.stringify(sessions)).not.toContain(token);
  });

  it("accepts the email in any letter case, with spaces around it", async () => {
    expect((await signIn(`  ${company.admin.email.toUpperCase()} `)).status).toBe(204);
  });

  it("answers the same for a wrong password and an unknown email", async () => {
    const wrong = await signIn(company.admin.email, "wrong-password");
    const unknown = await signIn("nobody@example.test", "wrong-password");

    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
      expect(res.get("Set-Cookie")).toBeUndefined();
    }
  });

  it("refuses a deactivated user and a suspended company", async () => {
    const user = await createTestUser(company.company.id, "sales");
    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
    const suspended = await createTestCompany("Suspended Company");
    await prisma.company.update({
      where: { id: suspended.company.id },
      data: { status: "SUSPENDED" },
    });

    for (const email of [user.email, suspended.admin.email]) {
      const res = await signIn(email);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("ACCOUNT_DISABLED");
    }
  });

  it("blocks an account after 8 failed tries, even with the right password", async () => {
    const user = await createTestUser(company.company.id, "sales");
    for (let i = 0; i < 8; i++) expect((await signIn(user.email, "wrong")).status).toBe(401);

    const res = await signIn(user.email);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("TOO_MANY_ATTEMPTS");
  });
});

describe("an open session", () => {
  it("returns the user, company, role and permissions, never the password hash", async () => {
    const res = await get("/auth/me", await sessionCookie(company.admin.email));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      user: { email: company.admin.email },
      company: { name: "First Company" },
      role: { key: "admin" },
    });
    expect(res.body.data.permissions).toContain("orders.approve");
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|password/i);
  });

  it.each(["", "naba_session=forged"])("is required (cookie: %s)", async (cookie) => {
    const res = await get("/auth/me", cookie);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("ends for good on sign-out", async () => {
    const cookie = await sessionCookie(company.admin.email);
    expect((await post("/auth/logout", cookie)).status).toBe(204);
    expect((await get("/auth/me", cookie)).status).toBe(401);
  });

  it("ends at once when the user is deactivated", async () => {
    const user = await createTestUser(company.company.id, "accounts");
    const cookie = await sessionCookie(user.email);
    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
    expect((await get("/auth/me", cookie)).status).toBe(401);
  });

  it.each([
    ["expired", { expiresAt: new Date(Date.now() - 1000) }],
    ["idle for 13 hours", { lastSeenAt: new Date(Date.now() - 13 * 3_600_000) }],
  ])("ends when %s", async (_name, data) => {
    const user = await createTestUser(company.company.id, "accounts");
    const cookie = await sessionCookie(user.email);
    await prisma.session.updateMany({ where: { userId: user.id }, data });
    expect((await get("/auth/me", cookie)).status).toBe(401);
  });
});

describe("roles", () => {
  it("lists only the roles of the signed-in user's company", async () => {
    const other = await createTestCompany("Second Company");
    const res = await get("/roles", await sessionCookie(company.admin.email));

    expect(res.status).toBe(200);
    const ids = res.body.data.map((role: { id: string }) => role.id);
    expect(ids.sort()).toEqual(company.company.roles.map((role) => role.id).sort());
    expect(ids).not.toContain(other.company.roles[0]!.id);
  });

  it("refuses users without the permission", async () => {
    const user = await createTestUser(company.company.id, "sales");
    const res = await get("/roles", await sessionCookie(user.email));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("cannot be borrowed from another company, even in the database", async () => {
    const other = await createTestCompany("Third Company");
    const change = prisma.membership.updateMany({
      where: { userId: company.admin.id },
      data: { roleId: other.company.roles[0]!.id },
    });
    await expect(change).rejects.toThrow();
  });
});

describe("audit log", () => {
  it("records sign-in, failure and sign-out", async () => {
    const user = await createTestUser(company.company.id, "accounts");
    await signIn(user.email, "wrong");
    await post("/auth/logout", await sessionCookie(user.email));

    const records = await prisma.auditLog.findMany({
      where: { targetId: user.id },
      orderBy: { createdAt: "asc" },
    });
    expect(records.map((record) => record.action)).toEqual([
      "auth.login_failed",
      "auth.login",
      "auth.logout",
    ]);
    expect(records.every((r) => r.requestId && r.companyId === company.company.id)).toBe(true);
  });

  it("cannot be changed or deleted", async () => {
    await expect(prisma.auditLog.updateMany({ data: { action: "x" } })).rejects.toThrow(/append only/);
    await expect(prisma.auditLog.deleteMany()).rejects.toThrow(/append only/);
  });
});

it("creates a company only as a whole", async () => {
  const before = await prisma.company.count({ where: { name: "Duplicate" } });
  await expect(createTestCompany("Duplicate", company.admin.email)).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect(await prisma.company.count({ where: { name: "Duplicate" } })).toBe(before);
});

it("keeps every table out of the public schema", async () => {
  const tables = await prisma.$queryRaw<{ schemaname: string }[]>`
    SELECT DISTINCT schemaname FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')`;
  expect(tables).toEqual([{ schemaname: "erp" }]);
});
