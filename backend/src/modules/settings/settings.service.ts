import { documentDefaults, type DocumentType, documentTypes } from "../../config/documents.js";
import { optionalModules } from "../../config/permissions.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { deleteFile, saveFile } from "../../services/file.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import * as repository from "./settings.repository.js";
import type {
  ModulesInput,
  NumberingInput,
  ProfileInput,
  SupportInput,
} from "./settings.schema.js";

export const getProfile = (companyId: string) => repository.findProfile(prisma, companyId);

export async function updateProfile(auth: AuthContext, input: ProfileInput, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { logoId, ...before } = await repository.findProfile(tx, companyId);
    await repository.saveProfile(tx, companyId, input);
    await auditChange(tx, auth, meta, {
      action: "settings.profile",
      targetType: "company",
      targetId: companyId,
      before,
      after: input,
    });
  });
}

/** Pass nothing to go back to having no logo. */
export async function replaceLogo(
  auth: AuthContext,
  image: { content: Buffer; contentType: string } | null,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { logoId: oldId } = await repository.findProfile(tx, companyId);
    if (!image && !oldId) return;
    const newId = image && (await saveFile(tx, companyId, image));
    await repository.saveLogo(tx, companyId, newId);
    if (oldId) await deleteFile(tx, companyId, oldId);
    await auditChange(tx, auth, meta, {
      action: image ? "settings.logo" : "settings.logo_remove",
      targetType: "company",
      targetId: companyId,
    });
  });
}

export async function listNumbering(companyId: string) {
  const saved = new Map((await repository.findSequences(companyId)).map((row) => [row.type, row]));
  return documentTypes.map((type) => {
    const { prefix, digits, nextNumber } = {
      nextNumber: 1,
      ...documentDefaults[type],
      ...saved.get(type),
    };
    return { type, prefix, digits, nextNumber };
  });
}

/** Numbers only go up: a lower one could be on a document that already exists. */
export async function updateNumbering(
  auth: AuthContext,
  type: DocumentType,
  input: NumberingInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const before = (await repository.lockSequence(tx, companyId, type)) ?? {
      ...documentDefaults[type],
      nextNumber: 1,
    };
    if (input.nextNumber < before.nextNumber) {
      throw new AppError(409, "NUMBER_TOO_LOW", `The next number is already ${before.nextNumber}`);
    }
    await repository.saveSequence(tx, companyId, type, input);
    await auditChange(tx, auth, meta, {
      action: "settings.numbering",
      targetType: "numbering",
      targetId: type,
      before,
      after: input,
    });
  });
}

export async function getModules(companyId: string) {
  const { profile, plan } = await prisma.company.findUniqueOrThrow({
    where: { id: companyId },
    select: {
      profile: { select: { hiddenModules: true } },
      plan: { select: { disabledModules: true } },
    },
  });
  const hidden = profile?.hiddenModules ?? [];
  return optionalModules.map((module) => ({
    module,
    hidden: hidden.includes(module),
    inPlan: !plan?.disabledModules.includes(module),
  }));
}

/** Switched-off modules disappear for everyone. Their records stay. */
export async function updateModules(
  auth: AuthContext,
  { hidden }: ModulesInput,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const before = await tx.companyProfile.findUnique({
      where: { companyId },
      select: { hiddenModules: true },
    });
    await tx.companyProfile.upsert({
      where: { companyId },
      create: { companyId, hiddenModules: hidden },
      update: { hiddenModules: hidden },
    });
    await auditChange(tx, auth, meta, {
      action: "settings.modules",
      targetType: "company",
      targetId: companyId,
      before: { hiddenModules: before?.hiddenModules ?? [] },
      after: { hiddenModules: hidden },
    });
  });
}

export const listSupportGrants = (companyId: string) =>
  prisma.supportGrant.findMany({
    where: { companyId },
    select: {
      id: true,
      reason: true,
      createdAt: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

/** Lets the platform team look at this company's records, and nothing more, for some hours. */
export async function grantSupport(
  auth: AuthContext,
  { reason, hours }: SupportInput,
  meta: RequestMeta,
) {
  const { companyId, userId } = auth;
  await prisma.$transaction(async (tx) => {
    const expiresAt = new Date(Date.now() + hours * 60 * 60_000);
    const { id } = await tx.supportGrant.create({
      data: { companyId, reason, expiresAt, grantedBy: userId },
      select: { id: true },
    });
    await auditChange(tx, auth, meta, {
      action: "support.grant",
      targetType: "support",
      targetId: id,
      after: { hours },
      reason,
    });
  });
}

export async function revokeSupport(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.supportGrant.updateMany({
      where: { companyId, id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw new AppError(404, "NOT_FOUND", "Permission not found");
    await auditChange(tx, auth, meta, {
      action: "support.revoke",
      targetType: "support",
      targetId: id,
    });
  });
}
