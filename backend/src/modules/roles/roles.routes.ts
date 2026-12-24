import { Router } from "express";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { listRoles } from "./roles.service.js";

export const rolesRoutes = Router();

rolesRoutes.get("/", authenticate, requirePermission("users.view"), async (req, res) => {
  res.json({ data: await listRoles(currentAuth(req).companyId) });
});
