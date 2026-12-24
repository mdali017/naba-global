import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import { addAction, addDocumentRoutes, addReasonAction } from "../../services/document-routes.js";
import { addPrintRoute } from "../../services/print/print-route.js";
import { printCreditNote } from "./credit-note.print.js";
import { listReturnsSchema, newReturnSchema, returnSchema } from "./sales-returns.schema.js";
import * as service from "./sales-returns.service.js";

export const salesReturnsRoutes = Router();
const router = salesReturnsRoutes;
const create = "returns.create";
const approve = "returns.approve";

router.use(authenticate);
addDocumentRoutes(router, {
  permissions: { view: "returns.view", create },
  schemas: { list: listReturnsSchema, create: newReturnSchema, update: returnSchema },
  list: service.listReturns,
  get: service.getReturn,
  create: service.createReturn,
  update: service.updateReturn,
});
addPrintRoute(router, "creditNote", "returns.view", printCreditNote);
addAction(router, "submit", create, (auth, id, meta) =>
  service.moveReturn(auth, id, "submit", undefined, meta),
);
addAction(router, "cancel", create, (auth, id, meta) =>
  service.moveReturn(auth, id, "cancel", undefined, meta),
);
addAction(router, "approve", approve, service.approveReturn);
addReasonAction(router, "send-back", approve, (auth, id, reason, meta) =>
  service.moveReturn(auth, id, "send_back", reason, meta),
);
addReasonAction(router, "reverse", approve, service.reverseReturn);
addAttachmentRoutes(router, "creditNote", { view: "returns.view", change: create });
