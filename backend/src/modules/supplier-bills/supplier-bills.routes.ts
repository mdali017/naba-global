import { type RequestHandler, Router } from "express";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateId } from "../../middlewares/validate-params.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import {
  addAction,
  addDocumentRoutes,
  addReasonAction,
} from "../../services/document-routes.js";
import { billSchema, listBillsSchema, newBillSchema } from "./supplier-bills.schema.js";
import * as service from "./supplier-bills.service.js";

export const supplierBillsRoutes = Router();
const router = supplierBillsRoutes;

router.use(authenticate);

/** `:id` is the supplier here. */
const openItems: RequestHandler<{ id: string }> = async (req, res) => {
  res.json({ data: await service.getOpenItems(currentAuth(req), req.params.id) });
};
router.get("/open/:id", requirePermission("supplierBills.view"), validateId, openItems);

addDocumentRoutes(router, {
  permissions: { view: "supplierBills.view", create: "supplierBills.create" },
  schemas: { list: listBillsSchema, create: newBillSchema, update: billSchema },
  list: service.listBills,
  get: service.getBill,
  create: service.createBill,
  update: service.updateBill,
});
addAction(router, "cancel", "supplierBills.create", service.cancelBill);
addAction(router, "post", "supplierBills.post", service.postBill);
addReasonAction(router, "reverse", "supplierBills.reverse", service.reverseBill);
addAttachmentRoutes(router, "supplierBill", {
  view: "supplierBills.view",
  change: "supplierBills.create",
});
