import { type RequestHandler, Router } from "express";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { requestMeta } from "../../services/audit.service.js";
import {
  type ListBackupsQuery,
  listBackupsSchema,
  type RestoreRequestInput,
  restoreRequestSchema,
} from "./backups.schema.js";
import * as service from "./backups.service.js";

/** Backups of the own company. Restoring one is decided by the platform. */
export const backupsRoutes = Router();
const router = backupsRoutes;
type ById = RequestHandler<{ id: string }>;
const view = requirePermission("settings.view");
const change = requirePermission("settings.create");

router.use(authenticate);
router.get("/", view, validateQuery(listBackupsSchema), async (req, res) => {
  const query = req.query as unknown as ListBackupsQuery;
  res.json(await service.listBackups(currentAuth(req), query));
});
router.post("/", change, async (req, res) => {
  // It goes on after this answer. The list tells how it ended.
  res.status(202).json({ data: await service.createBackup(currentAuth(req), requestMeta(req)) });
});
const show: ById = async (req, res) => {
  res.json({ data: await service.getBackup(currentAuth(req), req.params.id) });
};
router.get("/:id", view, validateId, show);
const ask: ById = async (req, res) => {
  const input = req.body as RestoreRequestInput;
  const data = await service.requestRestore(currentAuth(req), req.params.id, input, requestMeta(req));
  res.status(201).json({ data });
};
router.post("/:id/restore", change, validateId, validateBody(restoreRequestSchema), ask);
