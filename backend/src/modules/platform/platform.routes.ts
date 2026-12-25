import { Router } from "express";
import { authenticatePlatform } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import * as controller from "./platform.controller.js";
import {
  companySchema,
  inviteSchema,
  listActivitySchema,
  listCompaniesSchema,
  listRestoresSchema,
  newCompanySchema,
  planSchema,
  statusSchema,
} from "./platform.schema.js";

/** Runs the platform. Company users get nothing here, whatever their role. */
export const platformRoutes = Router();

platformRoutes.use(authenticatePlatform);
platformRoutes.get("/health", controller.getHealth);
platformRoutes.get("/activity", validateQuery(listActivitySchema), controller.listActivity);

platformRoutes.get("/plans", controller.listPlans);
platformRoutes.post("/plans", validateBody(planSchema), controller.createPlan);
platformRoutes.patch("/plans/:id", validateId, validateBody(planSchema), controller.updatePlan);
platformRoutes.delete("/plans/:id", validateId, controller.deletePlan);

platformRoutes.get("/companies", validateQuery(listCompaniesSchema), controller.listCompanies);
platformRoutes.post("/companies", validateBody(newCompanySchema), controller.createCompany);
platformRoutes.get("/companies/:id", validateId, controller.getCompany);
platformRoutes.patch(
  "/companies/:id",
  validateId,
  validateBody(companySchema),
  controller.updateCompany,
);
const reason = validateBody(statusSchema);
platformRoutes.post("/companies/:id/activate", validateId, reason, controller.activateCompany);
platformRoutes.post("/companies/:id/suspend", validateId, reason, controller.suspendCompany);
platformRoutes.post(
  "/companies/:id/invite",
  validateId,
  validateBody(inviteSchema),
  controller.inviteAdmin,
);
platformRoutes.post("/companies/:id/support", validateId, controller.openSupport);
platformRoutes.post("/support/close", controller.closeSupport);

platformRoutes.get("/restores", validateQuery(listRestoresSchema), controller.listRestores);
platformRoutes.post("/restores/:id/approve", validateId, controller.approveRestore);
platformRoutes.post("/restores/:id/reject", validateId, reason, controller.rejectRestore);
