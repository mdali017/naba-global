import { beforeAll, expect, it } from "vitest";
import { signInAs } from "../../testing/client.js";
import { createTestCompany, createTestUser } from "../../testing/fixtures.js";
import { makeSheet } from "../../testing/sheets.js";

type Client = Awaited<ReturnType<typeof signInAs>>;

let companyId: string;
let admin: Client;
let other: Client;
beforeAll(async () => {
  const home = await createTestCompany("Suppliers");
  companyId = home.company.id;
  admin = await signInAs(home.admin.email);
  other = await signInAs((await createTestCompany("Suppliers 2")).admin.email);
});

const supplier = (extra: object = {}) => ({ name: "Example Chemicals", paymentDays: 30, ...extra });
const create = async (extra: object = {}) => {
  const res = await admin.post("/suppliers", supplier(extra));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { id: string; code: string };
};
const get = async (id: string) => (await admin.get(`/suppliers/${id}`)).body.data;

it("shows what we owe as positive and our advance as negative", async () => {
  const owed = await create({ openingBalance: "7500.50", openingDate: "2026-12-01" });
  const advance = await create({ openingBalance: "-300", openingDate: "2026-12-01" });
  expect(owed.code).toBe("S-0001");
  expect((await get(owed.id)).balance).toBe("7500.50");
  expect((await get(advance.id)).balance).toBe("-300.00");
  const body = { amount: "8000", date: "2026-12-01", reason: "Corrected after a call" };
  expect((await admin.post(`/suppliers/${owed.id}/opening-balance`, body)).status).toBe(204);
  expect((await get(owed.id)).balance).toBe("8000.00");
});

it("is changed, switched off and deleted, only in its own company", async () => {
  const { id, code } = await create();
  expect((await other.get(`/suppliers/${id}`)).status).toBe(404);
  expect((await other.patch(`/suppliers/${id}`, supplier())).status).toBe(404);
  const update = supplier({ name: "Renamed", isActive: false });
  expect((await admin.patch(`/suppliers/${id}`, update)).status).toBe(204);
  expect(await get(id)).toMatchObject({ code, name: "Renamed", isActive: false });
  const inactive = await admin.get("/suppliers?status=inactive");
  expect(inactive.body.data).toHaveLength(1);
  expect((await admin.delete(`/suppliers/${id}`)).status).toBe(204);
  expect((await admin.get(`/suppliers/${id}`)).status).toBe(404);
});

it("lets accounts look, and keeps sales out", async () => {
  const accounts = await signInAs((await createTestUser(companyId, "accounts")).email);
  const sales = await signInAs((await createTestUser(companyId, "sales")).email);
  expect((await accounts.get("/suppliers")).status).toBe(200);
  expect((await accounts.post("/suppliers", supplier())).status).toBe(403);
  expect((await sales.get("/suppliers")).status).toBe(403);
});

it("imports from Excel without adding anyone twice", async () => {
  const file = await makeSheet([
    ["Code", "Name", "Payment days", "Opening balance"],
    ["SI-1", "Import One", 15, 100],
    ["SI-2", "Import Two", "soon", ""],
  ]);
  const send = async () =>
    (await admin.upload("post", "/suppliers/import", file, "application/octet-stream")).body.data;
  expect(await send()).toEqual({ added: 1, skipped: 0, invalid: 1 });
  expect(await send()).toEqual({ added: 0, skipped: 1, invalid: 1 });
});
