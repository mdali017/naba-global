import { type RequestHandler, Router } from "express";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { requestMeta } from "../../services/audit.service.js";
import { addAction, addReasonAction } from "../../services/document-routes.js";
import {
  type ListCommissionsQuery,
  listCommissionsSchema,
  payCommissionSchema,
} from "./commissions.schema.js";
import * as service from "./commissions.service.js";
import { workOutCommissions } from "./work-out.js";

export const commissionsRoutes = Router();
const router = commissionsRoutes;
const view = requirePermission("pricingRules.view");
const approve = "pricingRules.approve";

router.use(authenticate);
router.get("/", view, validateQuery(listCommissionsSchema), async (req, res) => {
  const query = req.query as unknown as ListCommissionsQuery;
  res.json(await service.listCommissions(currentAuth(req), query));
});
router.post("/work-out", requirePermission("pricingRules.create"), async (req, res) => {
  res.json({ data: await workOutCommissions(currentAuth(req), requestMeta(req)) });
});
const show: RequestHandler<{ id: string }> = async (req, res) => {
  res.json({ data: await service.getCommission(currentAuth(req), req.params.id) });
};
router.get("/:id", view, validateId, show);
addAction(router, "review", "pricingRules.create", service.reviewCommission);
addAction(router, "approve", approve, service.approveCommission);
addAction(router, "credit", approve, service.creditCommission);
addAction(router, "pay", approve, service.payCommission, payCommissionSchema);
addReasonAction(router, "reverse", approve, service.reverseCommission);
