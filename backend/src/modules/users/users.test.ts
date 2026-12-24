import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SystemRole } from "../../config/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { call, signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser, testPassword } from "../../testing/fixtures.js";

type Company = Awaited<ReturnType<typeof createTestCompany>>;
type Client = Awaited<ReturnType<typeof signInAs>>;

let home: Company;
let other: Company;
let admin: Client;
beforeAll(async () => {
  home = await createTestCompany("Home");
  other = await createTestCompany("Other");
  admin = await signInAs(home.admin.email);
});

const roleId = (key: SystemRole, company = home) =>
  company.company.roles.find((role) => role.systemKey === key)!.id;
const newEmail = () => `${randomUUID()}@example.test`;
const details = (user: { name: string; email: string }, key: SystemRole) => ({
  name: user.name,
  email: user.email,
  roleId: roleId(key),
});

async function invite(key: SystemRole = "sales") {
  const email = newEmail();
  const res = await admin.post("/users", { name: "New Person", email, roleId: roleId(key) });
  expect(res.status).toBe(201);
  return { email, id: res.body.data.id as string, token: res.body.data.passwordLink.token as string };
}

/** Signs in someone who may manage users but is not an admin. */
async function signInUserManager() {
  const role = await admin.post("/roles", {
    name: `Manager ${randomUUID()}`,
    permissions: ["users.view", "users.create", "dealers.view"],
  });
  const user = await createTestUser(home.company.id, "sales");
  await prisma.membership.updateMany({
    where: { userId: user.id },
    data: { roleId: role.body.data.id },
  });
  return { user, client: await signInAs(user.email) };
}

describe("listing users", () => {
  let company: Company;
  let client: Client;
  beforeAll(async () => {
    company = await createTestCompany("List");
    client = await signInAs(company.admin.email);
    for (const name of ["Rahim Uddin", "Karim Mia", "রহিমা খাতুন"]) {
      await createTestUser(company.company.id, "sales", { name });
    }
    await client.post("/users", {
      name: "Invited Person",
      email: newEmail(),
      roleId: roleId("factory", company),
    });
  });
  const names = async (query: string) => {
    const res = await client.get(`/users?${query}`);
    expect(res.status).toBe(200);
    return res.body.data.map((user: { name: string }) => user.name);
  };

  it("shows only this company's users, without any password data", async () => {
    const res = await client.get("/users?pageSize=100");
    expect(res.body.meta).toEqual({ page: 1, pageSize: 100, total: 5 });
    expect(res.body.data).toHaveLength(5);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(home.admin.email);
    expect(text).not.toMatch(/argon2|password|token/i);
  });

  it("searches name and email in any letter case, also in Bangla", async () => {
    expect(await names("search=rahim")).toEqual(["Rahim Uddin"]);
    expect(await names(`search=${encodeURIComponent("রহিমা")}`)).toEqual(["রহিমা খাতুন"]);
    expect(await names(`search=${company.admin.email.toUpperCase()}`)).toEqual(["Test Admin"]);
  });

  it("filters by status and role", async () => {
    expect(await names("status=invited")).toEqual(["Invited Person"]);
    expect(await names("status=inactive")).toEqual([]);
    expect(await names(`status=active&roleId=${roleId("admin", company)}`)).toEqual(["Test Admin"]);
  });

  it("sorts and pages without repeating or losing anyone", async () => {
    expect((await names("sort=name&order=desc&search=mia"))[0]).toBe("Karim Mia");
    const pages = await Promise.all([1, 2, 3].map((page) => names(`sort=role&pageSize=2&page=${page}`)));
    expect(pages.map((page) => page.length)).toEqual([2, 2, 1]);
    expect(new Set(pages.flat()).size).toBe(5);
  });

  it.each(["page=0", "pageSize=1000", "sort=passwordHash", "status=x", "roleId=1"])(
    "refuses %s",
    async (query) => {
      const res = await client.get(`/users?${query}`);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
    },
  );
});

describe("permissions", () => {
  it.each(["accounts", "sales", "factory"] as const)("keeps %s out completely", async (key) => {
    const user = await createTestUser(home.company.id, key);
    const client = await signInAs(user.email);
    const body = details({ name: "Some Body", email: newEmail() }, "sales");
    const attempts = [
      client.get("/users"),
      client.post("/users", body),
      client.patch(`/users/${user.id}`, body),
      client.post(`/users/${home.admin.id}/deactivate`),
      client.post(`/users/${user.id}/activate`),
      client.post(`/users/${home.admin.id}/password-link`),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(403);
  });

  it("needs a session", async () => {
    expect((await call("get", "/users")).status).toBe(401);
  });

  it("does not let a user manager reach beyond their own access", async () => {
    const { user, client } = await signInUserManager();
    const newAdmin = details({ name: "Sneaky", email: newEmail() }, "admin");
    const own = await prisma.membership.findFirstOrThrow({ where: { userId: user.id } });

    const attempts = [
      client.post("/users", newAdmin),
      client.post(`/users/${home.admin.id}/password-link`),
      client.post(`/users/${home.admin.id}/deactivate`),
      client.patch(`/users/${home.admin.id}`, { ...details(home.admin, "admin"), email: newEmail() }),
      client.patch(`/roles/${own.roleId}`, { name: "Mine", permissions: ["users.create", "cost.view"] }),
      client.post("/roles", { name: "Too much", permissions: ["profit.view"] }),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(403);
  });
});

describe("company isolation", () => {
  it("answers 'not found' for another company's users and roles", async () => {
    const body = details({ name: "Hacked", email: newEmail() }, "sales");
    const id = other.admin.id;
    const colleague = await createTestUser(home.company.id, "sales");
    const attempts = [
      admin.patch(`/users/${id}`, body),
      admin.post(`/users/${id}/deactivate`),
      admin.post(`/users/${id}/password-link`),
      admin.post("/users", { ...body, roleId: roleId("sales", other) }),
      admin.patch(`/users/${colleague.id}`, { ...body, roleId: roleId("sales", other) }),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(404);

    const untouched = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(untouched).toMatchObject({ name: "Test Admin", email: other.admin.email });
  });

  it("does not change the name, email or password of someone who is also in another company", async () => {
    const shared = await createTestUser(home.company.id, "sales");
    await prisma.membership.create({
      data: { companyId: other.company.id, userId: shared.id, roleId: roleId("sales", other) },
    });

    expect((await admin.post(`/users/${shared.id}/password-link`)).status).toBe(403);
    const rename = { ...details(shared, "sales"), name: "Renamed" };
    expect((await admin.patch(`/users/${shared.id}`, rename)).status).toBe(403);
    expect((await admin.patch(`/users/${shared.id}`, details(shared, "factory"))).status).toBe(204);
  });
});

describe("adding a user", () => {
  it("gives a one-time link that lets them choose a password and sign in", async () => {
    const { email, token } = await invite();

    const shown = await call("post", "/auth/password-link", { token });
    expect(shown.body.data).toEqual({ name: "New Person", email });
    const set = await call("post", "/auth/set-password", { token, password: "my-own-password" });
    expect(set.status).toBe(204);

    const me = await (await signInAs(email, "my-own-password")).get("/auth/me");
    expect(me.body.data.role.key).toBe("sales");

    const again = await call("post", "/auth/set-password", { token, password: "another-password" });
    expect(again.status).toBe(410);
    expect(again.body.error.code).toBe("LINK_INVALID");
  });

  it("stores only the hash of the link and never writes it to the audit log", async () => {
    const { id, token } = await invite();
    const link = await prisma.passwordLink.findFirstOrThrow({ where: { userId: id } });
    const records = await prisma.auditLog.findMany({ where: { targetId: id } });
    expect(JSON.stringify([link, records])).not.toContain(token);
    expect(records[0]).toMatchObject({ action: "user.create", actorId: home.admin.id });
  });

  it("does not let them sign in before they chose a password", async () => {
    const { email } = await invite();
    const res = await call("post", "/auth/login", { email, password: testPassword });
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("refuses an email that already has an account, in any letter case", async () => {
    const body = { name: "Copy", email: home.admin.email.toUpperCase(), roleId: roleId("sales") };
    const res = await admin.post("/users", body);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });

  it.each([{ name: "" }, { email: "not-an-email" }, { roleId: "1" }])("refuses %o", async (wrong) => {
    const body = { ...details({ name: "Fine Name", email: newEmail() }, "sales"), ...wrong };
    expect((await admin.post("/users", body)).status).toBe(422);
  });
});

describe("password links", () => {
  const setPassword = (token: string) =>
    call("post", "/auth/set-password", { token, password: "my-own-password" });

  it("stop working after 48 hours", async () => {
    const { id, token } = await invite();
    const link = await prisma.passwordLink.findFirstOrThrow({ where: { userId: id } });
    const hours = (link.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThanOrEqual(48);

    await prisma.passwordLink.updateMany({
      where: { userId: id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await call("post", "/auth/password-link", { token })).status).toBe(410);
    expect((await setPassword(token)).status).toBe(410);
  });

  it("are replaced by a newer link", async () => {
    const { id, token } = await invite();
    const renewed = await admin.post(`/users/${id}/password-link`);
    expect((await setPassword(token)).status).toBe(410);
    expect((await setPassword(renewed.body.data.token)).status).toBe(204);
  });

  it("reset a forgotten password and end every open session", async () => {
    const user = await createTestUser(home.company.id, "sales");
    const client = await signInAs(user.email);
    const link = await admin.post(`/users/${user.id}/password-link`);
    expect((await client.get("/auth/me")).status).toBe(200);

    expect((await setPassword(link.body.data.token)).status).toBe(204);
    expect((await client.get("/auth/me")).status).toBe(401);
    await expect(signInAs(user.email)).rejects.toThrow();
    await signInAs(user.email, "my-own-password");
  });

  it("refuse a short password without using up the link", async () => {
    const { token } = await invite();
    const short = await call("post", "/auth/set-password", { token, password: "short" });
    expect(short.status).toBe(422);
    expect((await setPassword(token)).status).toBe(204);
  });

  it("cannot be made for yourself or an inactive user", async () => {
    const own = await admin.post(`/users/${home.admin.id}/password-link`);
    expect(own.body.error.code).toBe("OWN_ACCOUNT");
    const { id } = await invite();
    await admin.post(`/users/${id}/deactivate`);
    expect((await admin.post(`/users/${id}/password-link`)).status).toBe(409);
  });
});

describe("changing a user", () => {
  let user: Awaited<ReturnType<typeof createTestUser>>;
  beforeEach(async () => {
    user = await createTestUser(home.company.id, "sales");
  });

  it("applies a new role to open sessions at once and records before and after", async () => {
    const client = await signInAs(user.email);
    const res = await admin.patch(`/users/${user.id}`, { ...details(user, "accounts"), name: "New Name" });
    expect(res.status).toBe(204);

    const me = await client.get("/auth/me");
    expect(me.body.data).toMatchObject({ user: { name: "New Name" }, role: { key: "accounts" } });
    const record = await prisma.auditLog.findFirstOrThrow({
      where: { action: "user.update", targetId: user.id },
    });
    expect(record.before).toMatchObject({ role: "Sales Executive" });
    expect(record.after).toMatchObject({ role: "Accounts", name: "New Name" });
  });

  it("deactivates at once, voids the link, and can be undone", async () => {
    const client = await signInAs(user.email);
    const link = await admin.post(`/users/${user.id}/password-link`);
    expect((await admin.post(`/users/${user.id}/deactivate`)).status).toBe(204);

    expect((await client.get("/auth/me")).status).toBe(401);
    await expect(signInAs(user.email)).rejects.toThrow("403");
    expect((await call("post", "/auth/password-link", link.body.data)).status).toBe(410);

    expect((await admin.post(`/users/${user.id}/activate`)).status).toBe(204);
    expect((await client.get("/auth/me")).status).toBe(401);
    expect((await call("post", "/auth/password-link", link.body.data)).status).toBe(410);
    await signInAs(user.email);
  });

  it("refuses to take an email that is in use", async () => {
    const res = await admin.patch(`/users/${user.id}`, {
      ...details(user, "sales"),
      email: home.admin.email,
    });
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });

  it("does not let admins deactivate themselves or change their own role", async () => {
    const own = home.admin;
    const off = await admin.post(`/users/${own.id}/deactivate`);
    const demoted = await admin.patch(`/users/${own.id}`, details(own, "sales"));
    for (const res of [off, demoted]) expect(res.body.error.code).toBe("OWN_ACCOUNT");
    expect((await admin.patch(`/users/${own.id}`, details(own, "admin"))).status).toBe(204);
  });

  it("keeps at least one admin who can sign in", async () => {
    const company = await createTestCompany("One admin");
    const role = await prisma.role.create({
      data: {
        companyId: company.company.id,
        name: "Everything",
        permissions: company.company.roles.find((r) => r.systemKey === "admin")!.permissions,
      },
    });
    const second = await createTestUser(company.company.id, "admin");
    await prisma.membership.updateMany({ where: { userId: second.id }, data: { roleId: role.id } });
    const client = await signInAs(second.email);

    const off = await client.post(`/users/${company.admin.id}/deactivate`);
    const demoted = await client.patch(`/users/${company.admin.id}`, {
      name: "Test Admin",
      email: company.admin.email,
      roleId: role.id,
    });
    for (const res of [off, demoted]) expect(res.body.error.code).toBe("LAST_ADMIN");
    await signInAs(company.admin.email);
  });
});

describe("changing your own password", () => {
  it("needs the current one and signs out the other devices", async () => {
    const user = await createTestUser(home.company.id, "sales");
    const [here, elsewhere] = [await signInAs(user.email), await signInAs(user.email)];

    const wrong = await here.post("/auth/change-password", {
      currentPassword: "not-the-password",
      newPassword: "a-new-password",
    });
    expect(wrong.body.error.code).toBe("WRONG_PASSWORD");

    const right = { currentPassword: testPassword, newPassword: "a-new-password" };
    expect((await here.post("/auth/change-password", right)).status).toBe(204);
    expect((await here.get("/auth/me")).status).toBe(200);
    expect((await elsewhere.get("/auth/me")).status).toBe(401);
    await signInAs(user.email, "a-new-password");
  });

  it("stops guessing after 8 wrong tries", async () => {
    const client = await signInAs((await createTestUser(home.company.id, "sales")).email);
    const guess = (currentPassword: string) =>
      client.post("/auth/change-password", { currentPassword, newPassword: "a-new-password" });
    for (let i = 0; i < 8; i++) expect((await guess("wrong")).status).toBe(422);
    expect((await guess(testPassword)).status).toBe(429);
  });
});
