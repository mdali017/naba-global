import { type RequestHandler, Router } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { requestMeta } from "../../services/audit.service.js";
import { addAction, addDocumentRoutes, addReasonAction } from "../../services/document-routes.js";
import * as payouts from "./payouts.service.js";
import {
  type AdvanceInput,
  advanceSchema,
  type ListPayoutsQuery,
  listPayoutsSchema,
  listSalariesSchema,
  type NewDirectSalaryInput,
  newDirectSalarySchema,
  newSalarySchema,
  type PayoutInput,
  payoutSchema,
  salarySchema,
} from "./salaries.schema.js";
import * as service from "./salaries.service.js";

type ById = RequestHandler<{ id: string }>;
const view = requirePermission("salaryPayments.view");
const post = requirePermission("salaryPayments.post");

export const salariesRoutes = Router();
salariesRoutes.use(authenticate);
salariesRoutes.get("/people", view, async (req, res) => {
  res.json({ data: await service.listPeople(prisma, currentAuth(req).companyId) });
});
salariesRoutes.post(
  "/direct",
  requirePermission("salaryPayments.create"),
  post,
  validateBody(newDirectSalarySchema),
  async (req, res) => {
    const data = await service.createDirectSalary(
      currentAuth(req),
      req.body as NewDirectSalaryInput,
      requestMeta(req),
    );
    res.status(201).json({ data });
  },
);
addDocumentRoutes(salariesRoutes, {
  permissions: { view: "salaryPayments.view", create: "salaryPayments.create" },
  schemas: { list: listSalariesSchema, create: newSalarySchema, update: salarySchema },
  list: service.listSalaries,
  get: service.getSalary,
  create: service.createSalary,
  update: service.updateSalary,
});
addAction(salariesRoutes, "post", "salaryPayments.post", service.postSalary);
addAction(salariesRoutes, "cancel", "salaryPayments.create", service.cancelSalary);
addReasonAction(salariesRoutes, "reverse", "salaryPayments.reverse", service.reverseSalary);
const pay: ById = async (req, res) => {
  const input = req.body as PayoutInput;
  const data = await payouts.paySalary(currentAuth(req), req.params.id, input, requestMeta(req));
  res.status(201).json({ data });
};
salariesRoutes.post("/:id/pay", post, validateId, validateBody(payoutSchema), pay);

/** What was handed out: parts of salaries, and advances. */
export const salaryPaymentsRoutes = Router();
salaryPaymentsRoutes.use(authenticate);
salaryPaymentsRoutes.get("/", view, validateQuery(listPayoutsSchema), async (req, res) => {
  const query = req.query as unknown as ListPayoutsQuery;
  res.json(await payouts.listPayouts(currentAuth(req), query));
});
salaryPaymentsRoutes.post("/", post, validateBody(advanceSchema), async (req, res) => {
  const input = req.body as AdvanceInput;
  res.status(201).json({
    data: await payouts.giveAdvance(currentAuth(req), input, requestMeta(req)),
  });
});
const show: ById = async (req, res) => {
  res.json({ data: await payouts.getPayout(currentAuth(req), req.params.id) });
};
salaryPaymentsRoutes.get("/:id", view, validateId, show);
addReasonAction(
  salaryPaymentsRoutes,
  "reverse",
  "salaryPayments.reverse",
  payouts.reversePayout,
);
