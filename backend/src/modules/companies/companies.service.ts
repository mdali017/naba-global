import { type SystemRole, systemRoles } from "../../config/permissions.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../lib/errors.js";
import { hashPassword } from "../../lib/password.js";
import { isUniqueViolation, prisma } from "../../lib/prisma.js";
import { type RequestMeta, writeAudit } from "../../services/audit.service.js";
import { createPasswordLink } from "../auth/password.service.js";
import { ensureAccounts } from "../../services/ledger.service.js";
import type { NewCompany } from "./companies.schema.js";

type Terms = Pick<Prisma.CompanyUncheckedCreateInput, "planId" | "userLimit" | "paidUntil" | "graceDays">;

/** Creates a company with its built-in roles, accounts and first admin, all or nothing. */
export async function createCompany(
  input: NewCompany,
  { meta, actorId, terms }: { meta?: RequestMeta; actorId?: string; terms?: Terms } = {},
) {
  const passwordHash = input.adminPassword ? await hashPassword(input.adminPassword) : null;

  try {
    return await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          name: input.companyName,
          ...terms,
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
      await ensureAccounts(tx, company.id);
      await writeAudit(
        tx,
        {
          companyId: company.id,
          actorId,
          action: "company.create",
          targetType: "company",
          targetId: company.id,
          after: { name: company.name, adminUserId: admin.id },
        },
        meta,
      );
      const passwordLink = passwordHash
        ? null
        : await createPasswordLink(tx, { companyId: company.id, userId: admin.id });
      return { company, admin, passwordLink };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, "CONFLICT", "This email already has an account");
    }
    throw error;
  }
}
