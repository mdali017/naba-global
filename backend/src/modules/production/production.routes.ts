import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import {
  addAction,
  addDocumentRoutes,
  addReasonAction,
} from "../../services/document-routes.js";
import {
  costsSchema,
  listProductionsSchema,
  newProductionSchema,
  productionSchema,
} from "./production.schema.js";
import * as service from "./production.service.js";

export const productionRoutes = Router();
const router = productionRoutes;
const approve = "production.approve";

router.use(authenticate);
addDocumentRoutes(router, {
  permissions: { view: "production.view", create: "production.create" },
  schemas: { list: listProductionsSchema, create: newProductionSchema, update: productionSchema },
  list: service.listProductions,
  get: service.getProduction,
  create: service.createProduction,
  update: service.updateProduction,
});
addAction(router, "costs", "production.create", service.setCosts, costsSchema);
addAction(router, "submit", "production.create", (auth, id, meta) =>
  service.moveProduction(auth, id, "submit", undefined, meta),
);
addAction(router, "cancel", "production.create", (auth, id, meta) =>
  service.moveProduction(auth, id, "cancel", undefined, meta),
);
addAction(router, "approve", approve, service.approveProduction);
addReasonAction(router, "send-back", approve, (auth, id, reason, meta) =>
  service.moveProduction(auth, id, "send_back", reason, meta),
);
addReasonAction(router, "reverse", "production.reverse", service.reverseProduction);
addAttachmentRoutes(router, "production", {
  view: "production.view",
  change: "production.create",
});
