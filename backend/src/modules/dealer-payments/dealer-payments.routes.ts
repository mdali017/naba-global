import { Router } from "express";
import { maxExportRows } from "../../lib/pagination.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import { addAction, addDocumentRoutes, addReasonAction } from "../../services/document-routes.js";
import { addPrintRoute } from "../../services/print/print-route.js";
import { exportList } from "../../services/export.service.js";
import {
  clearSchema,
  type ListPaymentsQuery,
  listPaymentsSchema,
  newPaymentSchema,
  paymentSchema,
  postSchema,
} from "./dealer-payments.schema.js";
import * as service from "./dealer-payments.service.js";
import { paymentColumns } from "./dealer-payments.sheet.js";
import { printReceipt } from "./receipt.print.js";

export const dealerPaymentsRoutes = Router();
const router = dealerPaymentsRoutes;
const post = "payments.post";

router.use(authenticate);
router.get(
  "/export",
  requirePermission("payments.export"),
  validateQuery(listPaymentsSchema),
  async (req, res) => {
    const query = req.query as unknown as ListPaymentsQuery;
    const page = { skip: 0, take: maxExportRows };
    const { data } = await service.listPayments(currentAuth(req), query, page);
    await exportList(req, res, {
      name: "payments",
      title: { en: "Payments from dealers", bn: "ডিলারের পেমেন্ট" },
      language: query.language,
      columns: paymentColumns(query.language),
      rows: data,
    });
  },
);
addDocumentRoutes(router, {
  permissions: { view: "payments.view", create: "payments.create" },
  schemas: { list: listPaymentsSchema, create: newPaymentSchema, update: paymentSchema },
  list: service.listPayments,
  get: service.getPayment,
  create: service.createPayment,
  update: service.updatePayment,
});
addPrintRoute(router, "receipt", "payments.view", printReceipt);
addAction(router, "post", post, service.postPayment, postSchema);
addAction(router, "clear", post, service.clearCheque, clearSchema);
addReasonAction(router, "bounce", post, service.bounceCheque);
addReasonAction(router, "reject", post, service.rejectPayment);
addReasonAction(router, "reverse", "payments.reverse", service.reversePayment);
// Such as a photo of the cheque or the deposit slip.
addAttachmentRoutes(router, "receipt", { view: "payments.view", change: "payments.create" });
