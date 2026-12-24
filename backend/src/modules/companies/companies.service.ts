import { type SystemRole, systemRoles } from "../../config/permissions.js";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../lib/errors.js";
import { hashPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import type { NewCompany } from "./companies.schema.js";

/** Creates a company with its built-in roles and first admin, all or nothing. */
export async function createCompany(input: NewCompany, meta?: RequestMeta) {
  const passwordHash = await hashPassword(input.adminPassword);

  try {
    return await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          name: input.companyName,
          roles: {
            create: (Object.keys(systemRoles) as SystemRole[]).map((systemKey) => ({
              systemKey,
              ...systemRoles[systemKey],
            })),
          },
        },
        include: { roles: true },
      });
      const adminRole = company.roles.find((role) => role.systemKey === "admin")!;
      const admin = await tx.user.create({
        data: { name: input.adminName, email: input.adminEmail, passwordHash },
      });
      await tx.membership.create({
        data: { companyId: company.id, userId: admin.id, roleId: adminRole.id },
      });
      await writeAudit(
        tx,
        {
          companyId: company.id,
          action: "company.create",
          targetType: "company",
          targetId: company.id,
          after: { name: company.name, adminUserId: admin.id },
        },
        meta,
      );
      return { company, admin };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(409, "CONFLICT", "This email already has an account");
    }
    throw error;
  }
}
