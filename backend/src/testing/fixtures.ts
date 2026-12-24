import { randomUUID } from "node:crypto";
import type { SystemRole } from "../config/permissions.js";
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
