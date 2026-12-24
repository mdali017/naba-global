import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import { addAction, addDocumentRoutes, addReasonAction } from "../../services/document-routes.js";
import { listRefundsSchema, newRefundSchema, refundSchema } from "./dealer-refunds.schema.js";
import * as service from "./dealer-refunds.service.js";

export const dealerRefundsRoutes = Router();
const router = dealerRefundsRoutes;

router.use(authenticate);
// Money that goes out is entered and posted by whoever may post payments.
addDocumentRoutes(router, {
  permissions: { view: "payments.view", create: "payments.post" },
  schemas: { list: listRefundsSchema, create: newRefundSchema, update: refundSchema },
  list: service.listRefunds,
  get: service.getRefund,
  create: service.createRefund,
  update: service.updateRefund,
});
addAction(router, "post", "payments.post", service.postRefund);
addAction(router, "cancel", "payments.post", service.cancelRefund);
addReasonAction(router, "reverse", "payments.reverse", service.reverseRefund);
addAttachmentRoutes(router, "dealerRefund", { view: "payments.view", change: "payments.post" });
