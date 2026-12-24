import { randomUUID } from "node:crypto";
import type { SystemRole } from "../config/permissions.js";
import type { ItemType } from "../generated/prisma/enums.js";
import { hashPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { createCompany } from "../modules/companies/companies.service.js";

/** Works only in the temporary test database. */
export const testPassword = "test-password-1";

export function createTestCompany(name = "Test Company", adminEmail = `${randomUUID()}@example.test`) {
  return createCompany({
    companyName: name,
    adminName: "Test Admin",
    adminEmail,
    adminPassword: testPassword,
  });
}

export async function createTestUser(
  companyId: string,
  role: SystemRole,
  { email = `${randomUUID()}@example.test`, name = `Test ${role}` } = {},
) {
  const { id: roleId } = await prisma.role.findFirstOrThrow({
    where: { companyId, systemKey: role },
  });
  return prisma.user.create({
    data: {
      name,
      email,
      passwordHash: await hashPassword(testPassword),
      memberships: { create: { companyId, roleId } },
    },
  });
}

/** The smallest picture a browser accepts: one transparent pixel. */
export const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

export async function createTestItem(
  companyId: string,
  { sku = randomUUID(), type = "RAW_MATERIAL" as ItemType } = {},
) {
  const unit =
    (await prisma.masterValue.findFirst({ where: { companyId, kind: "UNIT" } })) ??
    (await prisma.masterValue.create({ data: { companyId, kind: "UNIT", name: "Piece" } }));
  return prisma.item.create({
    data: { companyId, sku, name: `Item ${sku}`, type, unitId: unit.id },
  });
}

export async function createPlatformAdmin(email = `${randomUUID()}@example.test`) {
  return prisma.user.create({
    data: {
      name: "Test Platform Admin",
      email,
      passwordHash: await hashPassword(testPassword),
      isPlatformAdmin: true,
    },
  });
}
