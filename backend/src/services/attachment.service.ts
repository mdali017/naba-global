import type { RequestHandler, Router } from "express";
import { z } from "zod";
import type { Permission } from "../config/permissions.js";
import { AppError } from "../lib/errors.js";
import { attachmentBody, readAttachment } from "../lib/image.js";
import { prisma } from "../lib/prisma.js";
import { currentAuth, requirePermission } from "../middlewares/authenticate.js";
import { validateId, validateParams } from "../middlewares/validate-params.js";
import { validateQuery } from "../middlewares/validate-query.js";
import { auditChange, requestMeta } from "./audit.service.js";
import { type DocumentKind, documentNotFound, findDocument } from "./document.service.js";
import { deleteFile, saveFile, sendFile } from "./file.service.js";

const maxFiles = 10;
const fileParams = z.object({ id: z.uuid(), fileId: z.uuid() });
const nameQuery = z.object({ name: z.string().trim().min(1).max(150) });

/** Pictures and PDFs that belong to a document. Adds the addresses to the document's own router. */
export function addAttachmentRoutes(
  router: Router,
  kind: DocumentKind,
  permissions: { view: Permission; change: Permission },
) {
  const view = requirePermission(permissions.view);
  const change = requirePermission(permissions.change);

  async function getDocument(companyId: string, id: string) {
    const document = await findDocument(prisma, kind, companyId, id);
    if (!document) throw documentNotFound();
    return document;
  }

  const list: RequestHandler<{ id: string }> = async (req, res) => {
    const { companyId } = currentAuth(req);
    const { id } = req.params;
    await getDocument(companyId, id);
    const data = await prisma.attachment.findMany({
      where: { companyId, targetType: kind, targetId: id },
      select: { fileId: true, name: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    res.json({ data });
  };

  const add: RequestHandler<{ id: string }> = async (req, res) => {
    const auth = currentAuth(req);
    const { companyId, userId } = auth;
    const { id } = req.params;
    const { name } = req.query as { name: string };
    const { number } = await getDocument(companyId, id);
    const file = readAttachment(req.body);
    await prisma.$transaction(async (tx) => {
      const target = { companyId, targetType: kind, targetId: id };
      if ((await tx.attachment.count({ where: target })) >= maxFiles) {
        throw new AppError(409, "CONFLICT", `At most ${maxFiles} files`);
      }
      const fileId = await saveFile(tx, companyId, file);
      await tx.attachment.create({ data: { ...target, fileId, name, createdBy: userId } });
      await auditChange(tx, auth, requestMeta(req), {
        action: "file.add",
        targetType: kind,
        targetId: id,
        after: { name: number, file: name },
      });
    });
    res.status(204).end();
  };

  const find = (companyId: string, { id, fileId }: { id: string; fileId: string }) =>
    prisma.attachment.findFirst({
      where: { companyId, targetType: kind, targetId: id, fileId },
      select: { id: true, name: true },
    });

  const show: RequestHandler<{ id: string; fileId: string }> = async (req, res) => {
    const { companyId } = currentAuth(req);
    if (!(await find(companyId, req.params))) throw documentNotFound();
    // Opens in a tab of its own, where nothing in the file may run.
    res.set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'");
    await sendFile(res, companyId, req.params.fileId);
  };

  const remove: RequestHandler<{ id: string; fileId: string }> = async (req, res) => {
    const auth = currentAuth(req);
    const { companyId } = auth;
    const { id, fileId } = req.params;
    const { number, status } = await getDocument(companyId, id);
    const file = await find(companyId, req.params);
    if (!file) throw documentNotFound();
    // Evidence of something that was posted or approved stays.
    if (status !== "DRAFT") {
      throw new AppError(409, "WRONG_STATUS", "Files of this document are final", { status });
    }
    await prisma.$transaction(async (tx) => {
      await tx.attachment.delete({ where: { id: file.id } });
      await deleteFile(tx, companyId, fileId);
      await auditChange(tx, auth, requestMeta(req), {
        action: "file.remove",
        targetType: kind,
        targetId: id,
        before: { name: number, file: file.name },
      });
    });
    res.status(204).end();
  };

  router.get("/:id/files", view, validateId, list);
  router.post("/:id/files", change, validateId, validateQuery(nameQuery), attachmentBody, add);
  router.get("/:id/files/:fileId", view, validateParams(fileParams), show);
  router.delete("/:id/files/:fileId", change, validateParams(fileParams), remove);
}
