import type { RequestHandler, Router } from "express";
import { z } from "zod";
import type { Permission } from "../../config/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import type { AuthContext } from "../../modules/auth/auth.repository.js";
import { auditChange, requestMeta } from "../audit.service.js";
import type { DocumentKind } from "../document.service.js";
import type { Language } from "../spreadsheet.service.js";
import type { Html } from "./html.js";
import { type Print, startPrint } from "./layout.js";
import { renderPdf, sendPdf } from "./pdf.service.js";

const querySchema = z.object({ language: z.enum(["en", "bn"]).default("en") });

/** GET /:id/pdf, or another path. Records who printed what. */
export function addPrintRoute(
  router: Router,
  kind: DocumentKind | "invoice",
  permission: Permission,
  make: (auth: AuthContext, id: string, print: Print) => Promise<{ name: string; page: Html }>,
  { path = "pdf", landscape = false } = {},
) {
  const send: RequestHandler<{ id: string }> = async (req, res) => {
    const auth = currentAuth(req);
    const { language } = req.query as { language: Language };
    const { id } = req.params;
    const print = await startPrint(auth.companyId, language);
    const { name, page } = await make(auth, id, print);
    const content = await renderPdf(page, { landscape });
    await auditChange(prisma, auth, requestMeta(req), {
      action: "export.pdf",
      targetType: kind,
      targetId: id,
      after: { name },
    });
    sendPdf(res, name, content);
  };
  router.get(`/:id/${path}`, requirePermission(permission), validateId, validateQuery(querySchema), send);
}
