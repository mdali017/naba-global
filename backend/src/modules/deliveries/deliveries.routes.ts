import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import { addAction, addDocumentRoutes } from "../../services/document-routes.js";
import { addPrintRoute } from "../../services/print/print-route.js";
import { printChallan } from "./challan.print.js";
import { deliverySchema, listDeliveriesSchema, newDeliverySchema } from "./deliveries.schema.js";
import * as service from "./deliveries.service.js";

export const deliveriesRoutes = Router();
const router = deliveriesRoutes;

router.use(authenticate);
addDocumentRoutes(router, {
  permissions: { view: "deliveries.view", create: "deliveries.create" },
  schemas: { list: listDeliveriesSchema, create: newDeliverySchema, update: deliverySchema },
  list: service.listDeliveries,
  get: service.getDelivery,
  create: service.createDelivery,
  update: service.updateDelivery,
});
addPrintRoute(router, "challan", "deliveries.view", printChallan);
addAction(router, "post", "deliveries.post", service.postDelivery);
addAction(router, "cancel", "deliveries.create", service.cancelDelivery);
// Such as the signed challan.
addAttachmentRoutes(router, "challan", { view: "deliveries.view", change: "deliveries.create" });
