import { Router } from "express";
import { authenticate, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import {
  createRole,
  deleteRole,
  getRole,
  listPermissions,
  listRoles,
  updateRole,
} from "./roles.controller.js";
import { roleSchema } from "./roles.schema.js";

export const rolesRoutes = Router();

const view = requirePermission("users.view");
const manage = requirePermission("users.create");

rolesRoutes.use(authenticate);
rolesRoutes.get("/", view, listRoles);
rolesRoutes.get("/permissions", view, listPermissions);
rolesRoutes.get("/:id", view, validateId, getRole);
rolesRoutes.post("/", manage, validateBody(roleSchema), createRole);
rolesRoutes.patch("/:id", manage, validateId, validateBody(roleSchema), updateRole);
rolesRoutes.delete("/:id", manage, validateId, deleteRole);
