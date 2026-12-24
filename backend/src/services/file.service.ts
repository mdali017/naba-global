import type { Response } from "express";
import { AppError } from "../lib/errors.js";
import { type Db, prisma } from "../lib/prisma.js";

type NewFile = { content: Buffer; contentType: string };

export async function saveFile(db: Db, companyId: string, { content, contentType }: NewFile) {
  const { id } = await db.storedFile.create({
    data: { companyId, contentType, content: new Uint8Array(content) },
    select: { id: true },
  });
  return id;
}

export async function deleteFile(db: Db, companyId: string, id: string) {
  await db.storedFile.deleteMany({ where: { companyId, id } });
}

/** The caller has checked that the user may see it. The address changes with the file, so it can be kept. */
export async function sendFile(res: Response, companyId: string, id: string | null | undefined) {
  const file = id ? await prisma.storedFile.findFirst({ where: { companyId, id } }) : null;
  if (!file) throw new AppError(404, "NOT_FOUND", "File not found");
  res
    .set("Cache-Control", "private, max-age=31536000, immutable")
    .type(file.contentType)
    .send(Buffer.from(file.content));
}
