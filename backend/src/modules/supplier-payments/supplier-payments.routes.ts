import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import {
  addAction,
  addDocumentRoutes,
  addReasonAction,
} from "../../services/document-routes.js";
import {
  allocateSchema,
  listPaymentsSchema,
  newPaymentSchema,
  paymentSchema,
} from "./supplier-payments.schema.js";
import * as service from "./supplier-payments.service.js";

export const supplierPaymentsRoutes = Router();
const router = supplierPaymentsRoutes;

router.use(authenticate);
addDocumentRoutes(router, {
  permissions: { view: "supplierPayments.view", create: "supplierPayments.create" },
  schemas: { list: listPaymentsSchema, create: newPaymentSchema, update: paymentSchema },
  list: service.listPayments,
  get: service.getPayment,
  create: service.createPayment,
  update: service.updatePayment,
});
addAction(router, "cancel", "supplierPayments.create", service.cancelPayment);
addAction(router, "post", "supplierPayments.post", service.postPayment, allocateSchema);
addAction(router, "use-advance", "supplierPayments.post", service.useAdvance, allocateSchema);
addReasonAction(router, "reverse", "supplierPayments.reverse", service.reversePayment);
addAttachmentRoutes(router, "supplierPayment", {
  view: "supplierPayments.view",
  change: "supplierPayments.create",
});
