import { Router } from "express";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { type DashboardQuery, dashboardSchema } from "./dashboard.schema.js";
import { getDashboard } from "./dashboard.service.js";

export const dashboardRoutes = Router();

dashboardRoutes.use(authenticate, requirePermission("dashboard.view"));

dashboardRoutes.get("/", validateQuery(dashboardSchema), async (req, res) => {
  const query = req.query as unknown as DashboardQuery;
  res.json({ data: await getDashboard(currentAuth(req), query) });
});
