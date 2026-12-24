import { type RequestHandler, Router } from "express";
import { maxExportRows } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { auditChange, requestMeta } from "../../services/audit.service.js";
import { addAction } from "../../services/document-routes.js";
import { exportList } from "../../services/export.service.js";
import { startPrint } from "../../services/print/layout.js";
import { renderPdf, sendPdf } from "../../services/print/pdf.service.js";
import {
  type FollowUpInput,
  followUpSchema,
  type ListReceivablesQuery,
  listReceivablesSchema,
  type StatementQuery,
  statementSchema,
} from "./receivables.schema.js";
import * as service from "./receivables.service.js";
import { receivableColumns } from "./receivables.sheet.js";
import { printStatement, statementColumns, statementRows } from "./statement.print.js";
import { getStatement } from "./statement.service.js";

/** What dealers owe, by age, and chasing it. Every :id here is a dealer, except for follow-ups. */
export const receivablesRoutes = Router();
const router = receivablesRoutes;
type ById = RequestHandler<{ id: string }>;
const view = requirePermission("payments.view");
const list = validateQuery(listReceivablesSchema);

router.use(authenticate);
router.get("/", view, list, async (req, res) => {
  const query = req.query as unknown as ListReceivablesQuery;
  res.json(await service.listReceivables(currentAuth(req), query));
});
router.get("/export", requirePermission("payments.export"), list, async (req, res) => {
  const query = req.query as unknown as ListReceivablesQuery;
  const page = { skip: 0, take: maxExportRows };
  const { data } = await service.listReceivables(currentAuth(req), query, page);
  await exportList(req, res, {
    name: "receivables",
    title: { en: "What dealers owe", bn: "ডিলারদের বকেয়া" },
    language: query.language,
    columns: receivableColumns,
    rows: data,
  });
});

const finish: ById = async (req, res) => {
  await service.finishFollowUp(currentAuth(req), req.params.id, requestMeta(req));
  res.status(204).end();
};
router.post("/follow-ups/:id/done", requirePermission("payments.create"), validateId, finish);

const show: ById = async (req, res) => {
  res.json({ data: await service.getReceivable(currentAuth(req), req.params.id) });
};
router.get("/:id", view, validateId, show);
addAction(router, "settle", "payments.post", service.settleDealer);

const addFollowUp: ById = async (req, res) => {
  const input = req.body as FollowUpInput;
  const data = await service.addFollowUp(currentAuth(req), req.params.id, input, requestMeta(req));
  res.status(201).json({ data });
};
router.post(
  "/:id/follow-ups",
  requirePermission("payments.create"),
  validateId,
  validateBody(followUpSchema),
  addFollowUp,
);

const statementOf = (req: Parameters<ById>[0]) => {
  const { from, to, language } = req.query as unknown as StatementQuery;
  return { language, find: () => getStatement(currentAuth(req), req.params.id, { from, to }) };
};
const range = validateQuery(statementSchema);

const showStatement: ById = async (req, res) => {
  res.json({ data: await statementOf(req).find() });
};
router.get("/:id/statement", view, validateId, range, showStatement);

const statementPdf: ById = async (req, res) => {
  const auth = currentAuth(req);
  const { language, find } = statementOf(req);
  const statement = await find();
  const page = printStatement(statement, await startPrint(auth.companyId, language));
  const content = await renderPdf(page);
  const name = `Statement-${statement.dealer.code}`;
  await auditChange(prisma, auth, requestMeta(req), {
    action: "export.pdf",
    targetType: "dealer",
    targetId: statement.dealer.id,
    after: { name },
  });
  sendPdf(res, name, content);
};
router.get("/:id/statement/pdf", view, validateId, range, statementPdf);

const statementSheet: ById = async (req, res) => {
  const { language, find } = statementOf(req);
  const statement = await find();
  const title = { en: "Dealer statement", bn: "ডিলার স্টেটমেন্ট" };
  await exportList(req as unknown as Parameters<typeof exportList>[0], res, {
    name: `statement-${statement.dealer.code}`,
    title,
    language,
    columns: statementColumns,
    rows: statementRows(statement, language),
  });
};
const mayExport = requirePermission("payments.export");
router.get("/:id/statement/export", mayExport, validateId, range, statementSheet);
