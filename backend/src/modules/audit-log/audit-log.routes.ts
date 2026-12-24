import { Router } from "express";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { type ListAuditQuery, listAuditSchema } from "./audit-log.schema.js";
import { listActors, listAudit } from "./audit-log.service.js";

export const auditLogRoutes = Router();

auditLogRoutes.use(authenticate, requirePermission("auditLog.view"));

auditLogRoutes.get("/", validateQuery(listAuditSchema), async (req, res) => {
  // validateQuery has already replaced the raw text values.
  const query = req.query as unknown as ListAuditQuery;
  res.json(await listAudit(currentAuth(req).companyId, query));
});

auditLogRoutes.get("/actors", async (req, res) => {
  res.json({ data: await listActors(currentAuth(req).companyId) });
});
