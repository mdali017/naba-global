import { prisma } from "../../lib/prisma.js";

export function listRoles(companyId: string) {
  return prisma.role.findMany({
    where: { companyId },
    select: { id: true, name: true, systemKey: true, permissions: true },
    orderBy: { name: "asc" },
  });
}
