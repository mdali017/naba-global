import { beforeAll, describe, expect, it } from "vitest";
import { allPermissions, type SystemRole } from "../../config/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser } from "../../testing/fixtures.js";

let home: Awaited<ReturnType<typeof createTestCompany>>;
let admin: Awaited<ReturnType<typeof signInAs>>;
beforeAll(async () => {
  home = await createTestCompany("Roles");
  admin = await signInAs(home.admin.email);
});

const builtIn = (key: SystemRole) => home.company.roles.find((role) => role.systemKey === key)!;
const create = async (name: string, permissions = ["dealers.view"]) => {
  const res = await admin.post("/roles", { name, permissions });
  expect(res.status).toBe(201);
  return res.body.data.id as string;
};

it("lists the roles with the number of users", async () => {
  const res = await admin.get("/roles");
  expect(res.body.data).toHaveLength(4);
  expect(res.body.data.find((role: { systemKey: string }) => role.systemKey === "admin")).toMatchObject({
    name: "Company Admin",
    userCount: 1,
  });
});

it("offers every permission for the form", async () => {
  const res = await admin.get("/roles/permissions");
  const names = res.body.data.flatMap((item: { module: string; actions: string[] }) =>
    item.actions.map((action) => `${item.module}.${action}`),
  );
  expect(names).toEqual(allPermissions);
});

describe("a custom role", () => {
  it("is created without repeats, in one order, and shown again", async () => {
    const id = await create("Area manager", ["orders.view", "dealers.view", "orders.view"]);
    const res = await admin.get(`/roles/${id}`);
    expect(res.body.data).toEqual({
      id,
      name: "Area manager",
      systemKey: null,
      assignedOnly: false,
      permissions: ["dealers.view", "orders.view"],
      userCount: 0,
    });
  });

  it("refuses unknown permissions, an empty role and a name in use", async () => {
    for (const permissions of [["everything"], []]) {
      expect((await admin.post("/roles", { name: "Wrong", permissions })).status).toBe(422);
    }
    const twice = await admin.post("/roles", { name: "Accounts", permissions: ["dealers.view"] });
    expect(twice.body.error.code).toBe("NAME_TAKEN");
  });

  it("can have the same name in another company", async () => {
    await create("Same name");
    const other = await createTestCompany("Roles 2");
    const client = await signInAs(other.admin.email);
    const body = { name: "Same name", permissions: ["dealers.view"] };
    expect((await client.post("/roles", body)).status).toBe(201);
  });

  it("is deleted only while nobody has it", async () => {
    const id = await create("Short lived");
    const user = await createTestUser(home.company.id, "sales");
    await prisma.membership.updateMany({ where: { userId: user.id }, data: { roleId: id } });
    expect((await admin.delete(`/roles/${id}`)).body.error.code).toBe("ROLE_IN_USE");

    await prisma.membership.updateMany({
      where: { userId: user.id },
      data: { roleId: builtIn("sales").id },
    });
    expect((await admin.delete(`/roles/${id}`)).status).toBe(204);
    expect((await admin.get(`/roles/${id}`)).status).toBe(404);
    const record = await prisma.auditLog.findFirstOrThrow({
      where: { action: "role.delete", targetId: id },
    });
    expect(record.before).toMatchObject({ name: "Short lived" });
  });
});

describe("a built-in role", () => {
  it("can get other permissions, which apply to open sessions at once", async () => {
    const user = await createTestUser(home.company.id, "factory");
    const client = await signInAs(user.email);
    expect((await client.get("/users")).status).toBe(403);

    const { id, name, permissions } = builtIn("factory");
    const body = { name, permissions: [...permissions, "users.view"] };
    expect((await admin.patch(`/roles/${id}`, body)).status).toBe(204);
    expect((await client.get("/users")).status).toBe(200);

    expect((await admin.patch(`/roles/${id}`, { name, permissions })).status).toBe(204);
    expect((await client.get("/users")).status).toBe(403);
  });

  it("keeps its name, cannot be deleted, and the admin role never changes", async () => {
    const { id, permissions } = builtIn("sales");
    const attempts = [
      await admin.patch(`/roles/${id}`, { name: "Renamed", permissions }),
      await admin.delete(`/roles/${id}`),
      await admin.patch(`/roles/${builtIn("admin").id}`, {
        name: "Company Admin",
        permissions: ["users.view"],
      }),
    ];
    for (const res of attempts) expect(res.body.error.code).toBe("BUILT_IN_ROLE");
  });
});

it("hides roles of another company", async () => {
  const other = await createTestCompany("Roles 3");
  const id = other.company.roles[0]!.id;
  const body = { name: "Taken over", permissions: ["dealers.view"] };
  for (const res of [
    await admin.get(`/roles/${id}`),
    await admin.patch(`/roles/${id}`, body),
    await admin.delete(`/roles/${id}`),
  ]) {
    expect(res.status).toBe(404);
  }
});
