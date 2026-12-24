import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import {
  addAction,
  addDocumentRoutes,
  addReasonAction,
} from "../../services/document-routes.js";
import { listReturnsSchema, newReturnSchema, returnSchema } from "./purchase-returns.schema.js";
import * as service from "./purchase-returns.service.js";

/** The store writes down what goes back. Posting it changes what we owe, so an admin does that. */
export const purchaseReturnsRoutes = Router();
const router = purchaseReturnsRoutes;

router.use(authenticate);
addDocumentRoutes(router, {
  permissions: { view: "goodsReceipts.view", create: "goodsReceipts.create" },
  schemas: { list: listReturnsSchema, create: newReturnSchema, update: returnSchema },
  list: service.listReturns,
  get: service.getReturn,
  create: service.createReturn,
  update: service.updateReturn,
});
addAction(router, "cancel", "goodsReceipts.create", service.cancelReturn);
addAction(router, "post", "goodsReceipts.reverse", service.postReturn);
addReasonAction(router, "reverse", "goodsReceipts.reverse", service.reverseReturn);
addAttachmentRoutes(router, "purchaseReturn", {
  view: "goodsReceipts.view",
  change: "goodsReceipts.create",
});
