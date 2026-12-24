import { Router } from "express";
import { z } from "zod";
import { MoneyKind } from "../../generated/prisma/enums.js";
import { AppError } from "../../lib/errors.js";
import { type Db, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { auditChange, requestMeta } from "../../services/audit.service.js";
import { ensureAccounts } from "../../services/ledger.service.js";
import type { AuthContext } from "../auth/auth.repository.js";

const accountSchema = z.object({
  name: z.string().trim().min(2).max(100),
  kind: z.enum(MoneyKind),
  isActive: z.boolean().default(true),
});
type AccountInput = z.infer<typeof accountSchema>;

/** Cash boxes, bank accounts and mobile wallets. They are accounts in the books as well. */
export const moneyAccountsRoutes = Router();

moneyAccountsRoutes.use(authenticate);

const change = requirePermission("settings.create");
const users = ["supplierPayments.view", "payments.view", "accounts.view", "settings.view"];

moneyAccountsRoutes.get("/", async (req, res) => {
  const { companyId, permissions } = currentAuth(req);
  if (!permissions.some((name) => users.includes(name))) {
    throw new AppError(403, "FORBIDDEN", "Needs a permission for payments");
  }
  await ensureAccounts(prisma, companyId);
  const rows = await prisma.account.findMany({
    where: { companyId, moneyKind: { not: null } },
    select: { id: true, code: true, name: true, moneyKind: true, isActive: true, systemKey: true },
    orderBy: { code: "asc" },
  });
  res.json({
    data: rows.map(({ moneyKind, systemKey, ...row }) => ({
      ...row,
      kind: moneyKind,
      isBuiltIn: systemKey !== null,
    })),
  });
});

/** The next free code below the first other asset. */
async function nextCode(db: Db, companyId: string) {
  const last = await db.account.findFirst({
    where: { companyId, code: { gte: "1000", lt: "1100" } },
    select: { code: true },
    orderBy: { code: "desc" },
  });
  const code = String(Number(last?.code ?? "1000") + 1);
  if (code >= "1100") throw new AppError(409, "CONFLICT", "No free account code left");
  return code;
}

async function save(auth: AuthContext, id: string | null, input: AccountInput, meta: object) {
  const { companyId } = auth;
  const { name, kind, isActive } = input;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM erp.companies WHERE id = ${companyId}::uuid FOR NO KEY UPDATE`;
    const before = id
      ? await tx.account.findFirst({
          where: { companyId, id, moneyKind: { not: null } },
          select: { name: true, moneyKind: true, isActive: true, systemKey: true },
        })
      : null;
    if (id && !before) throw new AppError(404, "NOT_FOUND", "Account not found");
    const same = await tx.account.count({
      where: { companyId, id: id ? { not: id } : undefined, name: { equals: name, mode: "insensitive" } },
    });
    if (same > 0) throw new AppError(409, "NAME_TAKEN", "Another account has this name");
    // The built-in cash account can get another name, but stays what it is.
    const data = before?.systemKey ? { name } : { name, moneyKind: kind, isActive };
    const account = id
      ? await tx.account.update({ where: { companyId_id: { companyId, id } }, data })
      : await tx.account.create({
          data: { ...data, companyId, type: "ASSET", code: await nextCode(tx, companyId) },
        });
    await auditChange(tx, auth, meta, {
      action: id ? "moneyAccount.update" : "moneyAccount.create",
      targetType: "moneyAccount",
      targetId: account.id,
      before: before ? { name: before.name, isActive: before.isActive } : undefined,
      after: { name, isActive: account.isActive },
    });
  });
}

moneyAccountsRoutes.post("/", change, validateBody(accountSchema), async (req, res) => {
  try {
    await save(currentAuth(req), null, req.body, requestMeta(req));
  } catch (error) {
    throw isUniqueViolation(error) ? new AppError(409, "CONFLICT", "Try again") : error;
  }
  res.status(204).end();
});

moneyAccountsRoutes.patch("/:id", change, validateId, validateBody(accountSchema), async (req, res) => {
  await save(currentAuth(req), String(req.params.id), req.body, requestMeta(req));
  res.status(204).end();
});
