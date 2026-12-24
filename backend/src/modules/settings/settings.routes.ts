import { Router } from "express";
import { imageBody } from "../../lib/image.js";
import { authenticate, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId, validateParams } from "../../middlewares/validate-params.js";
import {
  deleteLogo,
  getLogo,
  getModules,
  getProfile,
  grantSupport,
  listNumbering,
  listSupportGrants,
  revokeSupport,
  updateModules,
  updateNumbering,
  updateProfile,
  uploadLogo,
} from "./settings.controller.js";
import {
  modulesSchema,
  numberingParams,
  numberingSchema,
  profileSchema,
  supportSchema,
} from "./settings.schema.js";

export const settingsRoutes = Router();

const view = requirePermission("settings.view");
const change = requirePermission("settings.create");

settingsRoutes.use(authenticate);
settingsRoutes.get("/profile", view, getProfile);
settingsRoutes.patch("/profile", change, validateBody(profileSchema), updateProfile);
// Everyone in the company sees the logo in the top bar.
settingsRoutes.get("/logo", getLogo);
settingsRoutes.put("/logo", change, imageBody, uploadLogo);
settingsRoutes.delete("/logo", change, deleteLogo);
settingsRoutes.get("/numbering", view, listNumbering);
settingsRoutes.patch(
  "/numbering/:type",
  change,
  validateParams(numberingParams),
  validateBody(numberingSchema),
  updateNumbering,
);
settingsRoutes.get("/modules", view, getModules);
settingsRoutes.patch("/modules", change, validateBody(modulesSchema), updateModules);
settingsRoutes.get("/support", change, listSupportGrants);
settingsRoutes.post("/support", change, validateBody(supportSchema), grantSupport);
settingsRoutes.post("/support/:id/revoke", change, validateId, revokeSupport);
