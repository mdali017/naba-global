import { type RequestHandler, Router } from "express";
import type { ZodType } from "zod";
import { prisma } from "../../lib/prisma.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { type RequestMeta, requestMeta } from "../../services/audit.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import {
  commissionRuleSchema,
  discountRuleSchema,
  type SalesSettingsInput,
  salesSettingsSchema,
  type TaxRateInput,
  taxRateSchema,
} from "./pricing.schema.js";
import * as service from "./pricing.service.js";

export const pricingRoutes = Router();

const view = requirePermission("pricingRules.view");
const change = requirePermission("pricingRules.create");

pricingRoutes.use(authenticate);
pricingRoutes.get("/settings", view, async (req, res) => {
  res.json({ data: await service.getSalesSettings(prisma, currentAuth(req).companyId) });
});
pricingRoutes.patch("/settings", change, validateBody(salesSettingsSchema), async (req, res) => {
  const input = req.body as SalesSettingsInput;
  await service.updateSalesSettings(currentAuth(req), input, requestMeta(req));
  res.status(204).end();
});

const list =
  (find: (companyId: string) => Promise<unknown[]>): RequestHandler =>
  async (req, res) => {
    res.json({ data: await find(currentAuth(req).companyId) });
  };

pricingRoutes.get("/tax-rates", view, list(service.listTaxRates));
pricingRoutes.post("/tax-rates", change, validateBody(taxRateSchema), async (req, res) => {
  const input = req.body as TaxRateInput;
  const data = await service.createTaxRate(currentAuth(req), input, requestMeta(req));
  res.status(201).json({ data });
});
const removeRate: RequestHandler<{ id: string }> = async (req, res) => {
  await service.deleteTaxRate(currentAuth(req), req.params.id, requestMeta(req));
  res.status(204).end();
};
pricingRoutes.delete("/tax-rates/:id", change, validateId, removeRate);

function addRuleRoutes<Input>(
  path: string,
  schema: ZodType<Input>,
  find: (companyId: string) => Promise<unknown[]>,
  save: (
    auth: AuthContext,
    id: string | undefined,
    input: Input,
    meta: RequestMeta,
  ) => Promise<{ id: string }>,
) {
  pricingRoutes.get(path, view, list(find));
  pricingRoutes.post(path, change, validateBody(schema), async (req, res) => {
    const data = await save(currentAuth(req), undefined, req.body as Input, requestMeta(req));
    res.status(201).json({ data });
  });
  const update: RequestHandler<{ id: string }> = async (req, res) => {
    await save(currentAuth(req), req.params.id, req.body as Input, requestMeta(req));
    res.status(204).end();
  };
  pricingRoutes.patch(`${path}/:id`, change, validateId, validateBody(schema), update);
}

addRuleRoutes(
  "/discount-rules",
  discountRuleSchema,
  service.listDiscountRules,
  service.saveDiscountRule,
);
addRuleRoutes(
  "/commission-rules",
  commissionRuleSchema,
  service.listCommissionRules,
  service.saveCommissionRule,
);
