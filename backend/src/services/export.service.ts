import type { Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { currentAuth } from "../middlewares/authenticate.js";
import { auditChange, requestMeta } from "./audit.service.js";
import {
  buildWorkbook,
  type Language,
  type SheetColumn,
  sendWorkbook,
} from "./spreadsheet.service.js";

type ExportInput<Row> = {
  /** File name and audit target, such as "dealers". */
  name: string;
  title: Record<Language, string>;
  language: Language;
  columns: SheetColumn<Row>[];
  rows: Row[];
};

/** Sends a list as an Excel file and records who took it. */
export async function exportList<Row>(req: Request, res: Response, input: ExportInput<Row>) {
  const auth = currentAuth(req);
  const { name, ...sheet } = input;
  const content = await buildWorkbook({ company: auth.companyName, ...sheet });
  await auditChange(prisma, auth, requestMeta(req), {
    action: "export.list",
    targetType: name,
    after: { list: name, count: input.rows.length },
  });
  sendWorkbook(res, name, content);
}
