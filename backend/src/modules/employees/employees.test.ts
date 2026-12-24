import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../lib/prisma.js";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser, tinyPng } from "../../testing/fixtures.js";
import { makeSheet } from "../../testing/sheets.js";

type Client = Awaited<ReturnType<typeof signInAs>>;

let home: Awaited<ReturnType<typeof createTestCompany>>;
let admin: Client;
let other: Client;
beforeAll(async () => {
  home = await createTestCompany("Employees");
  admin = await signInAs(home.admin.email);
  other = await signInAs((await createTestCompany("Employees 2")).admin.email);
});

const create = async (extra: object = {}) => {
  const res = await admin.post("/employees", { name: "Example Person", ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { id: string; code: string };
};
const get = async (id: string) => (await admin.get(`/employees/${id}`)).body.data;

it("keeps the joining date as it was entered and numbers the codes", async () => {
  const { id, code } = await create({ joiningDate: "2026-01-01", mobile: "01700000000" });
  expect(code).toBe("E-0001");
  expect(await get(id)).toMatchObject({ joiningDate: "2026-01-01", isActive: true, user: null });
  expect((await other.get(`/employees/${id}`)).status).toBe(404);
  expect((await admin.post("/employees", { name: "X Y", joiningDate: "31-12-2026" })).status).toBe(422);
});

describe("a linked account", () => {
  it("belongs to one employee, and stops working the moment they leave", async () => {
    const user = await createTestUser(home.company.id, "sales");
    const client = await signInAs(user.email);
    const { id } = await create({ userId: user.id });
    const second = await admin.post("/employees", { name: "Second Person", userId: user.id });
    expect(second.body.error.code).toBe("USER_LINKED");
    const free = (await admin.get("/employees/free-users")).body.data;
    expect(free.map((row: { id: string }) => row.id)).not.toContain(user.id);

    const leave = { name: "Example Person", userId: user.id, isActive: false };
    expect((await admin.patch(`/employees/${id}`, leave)).status).toBe(204);
    expect((await client.get("/auth/me")).status).toBe(401);
    await expect(signInAs(user.email)).rejects.toThrow("403");
    expect(await get(id)).toMatchObject({ isActive: false, user: { id: user.id } });

    await admin.patch(`/employees/${id}`, { ...leave, isActive: true });
    await expect(signInAs(user.email)).rejects.toThrow("403");
  });

  it("cannot be used to lock yourself out, and then nothing is saved", async () => {
    const { id } = await create({ userId: home.admin.id });
    const leave = { name: "Example Person", userId: home.admin.id, isActive: false };
    expect((await admin.patch(`/employees/${id}`, leave)).body.error.code).toBe("OWN_ACCOUNT");
    expect((await get(id)).isActive).toBe(true);
  });

  it("must be of this company", async () => {
    const stranger = await createTestCompany("Employees 3");
    const res = await admin.post("/employees", { name: "Wrong", userId: stranger.admin.id });
    expect(res.status).toBe(422);
  });
});

it("shows photos only to those who may see employees", async () => {
  const { id } = await create();
  const sales = await signInAs((await createTestUser(home.company.id, "sales")).email);
  expect((await admin.upload("put", `/employees/${id}/photo`, tinyPng)).status).toBe(204);
  expect((await admin.get(`/employees/${id}/photo`)).body).toEqual(tinyPng);
  expect((await sales.get(`/employees/${id}/photo`)).status).toBe(403);
  expect((await other.get(`/employees/${id}/photo`)).status).toBe(404);
  expect((await admin.delete(`/employees/${id}`)).status).toBe(204);
  expect(await prisma.storedFile.count({ where: { companyId: home.company.id } })).toBe(0);
});

it("imports from Excel and adds missing departments", async () => {
  const file = await makeSheet([
    ["Code", "Name", "Department", "Joining date"],
    ["IMP-1", "Import One", "Factory floor", new Date("2025-06-15")],
    ["IMP-2", "Import Two", "Factory floor", "15/06/2025"],
  ]);
  const res = await admin.upload("post", "/employees/import", file, "application/octet-stream");
  expect(res.body.data).toEqual({ added: 1, skipped: 0, invalid: 1 });
  const [row] = (await admin.get("/employees?search=IMP-1")).body.data;
  expect(row).toMatchObject({ joiningDate: "2025-06-15", department: { name: "Factory floor" } });
});
