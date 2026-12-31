import { type RequestHandler, Router } from "express";
import { maxExportRows } from "../../lib/pagination.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { exportList } from "../../services/export.service.js";
import { startPrint } from "../../services/print/layout.js";
import { addPrintRoute } from "../../services/print/print-route.js";
import { printInvoice, printMushak } from "./invoice.print.js";
import {
  type ListAllInvoicesQuery,
  type ListInvoicesQuery,
  listAllInvoicesSchema,
  listInvoicesSchema,
} from "./invoices.schema.js";
import * as service from "./invoices.service.js";
import { invoiceColumns } from "./invoices.sheet.js";

/** Invoices are made by deliveries and never changed, so there is nothing to send here. */
export const invoicesRoutes = Router();
const router = invoicesRoutes;
const view = "invoices.view";
const list = validateQuery(listInvoicesSchema);

router.use(authenticate);
router.get("/", requirePermission(view), list, async (req, res) => {
  const query = req.query as unknown as ListInvoicesQuery;
  res.json(await service.listInvoices(currentAuth(req), query));
});
router.get("/all", requirePermission(view), validateQuery(listAllInvoicesSchema), async (req, res) => {
  const query = req.query as unknown as ListAllInvoicesQuery;
  res.json(await service.listAllInvoices(currentAuth(req), query));
});
router.get("/export", requirePermission("invoices.export"), list, async (req, res) => {
  const query = req.query as unknown as ListInvoicesQuery;
  const page = { skip: 0, take: maxExportRows };
  const { data } = await service.listInvoices(currentAuth(req), query, page);
  await exportList(req, res, {
    name: "invoices",
    title: { en: "Invoices", bn: "ইনভয়েস" },
    language: query.language,
    columns: invoiceColumns(query.language),
    rows: data,
  });
});
const show: RequestHandler<{ id: string }> = async (req, res) => {
  const auth = currentAuth(req);
  const invoice = await service.getInvoice(auth, req.params.id);
  const { company } = await startPrint(auth.companyId, "en");
  // Whether the VAT form can be printed.
  const hasMushak = Boolean(company.bin) && invoice.lines.some((line) => line.taxCode);
  res.json({ data: { ...invoice, hasMushak } });
};
router.get("/:id", requirePermission(view), validateId, show);
addPrintRoute(router, "invoice", view, printInvoice);
addPrintRoute(router, "invoice", view, printMushak, { path: "mushak", landscape: true });
