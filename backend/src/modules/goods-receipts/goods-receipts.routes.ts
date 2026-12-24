import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import {
  addAction,
  addDocumentRoutes,
  addReasonAction,
} from "../../services/document-routes.js";
import { listReceiptsSchema, newReceiptSchema, receiptSchema } from "./goods-receipts.schema.js";
import * as service from "./goods-receipts.service.js";

export const goodsReceiptsRoutes = Router();
const router = goodsReceiptsRoutes;

router.use(authenticate);
addDocumentRoutes(router, {
  permissions: { view: "goodsReceipts.view", create: "goodsReceipts.create" },
  schemas: { list: listReceiptsSchema, create: newReceiptSchema, update: receiptSchema },
  list: service.listReceipts,
  get: service.getReceipt,
  create: service.createReceipt,
  update: service.updateReceipt,
});
addAction(router, "cancel", "goodsReceipts.create", service.cancelReceipt);
addAction(router, "post", "goodsReceipts.post", service.postReceipt);
addReasonAction(router, "reverse", "goodsReceipts.reverse", service.reverseReceipt);
addAttachmentRoutes(router, "goodsReceipt", {
  view: "goodsReceipts.view",
  change: "goodsReceipts.create",
});
