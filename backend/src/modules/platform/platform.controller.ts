import type { RequestHandler } from "express";
import { currentPlatform } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import type {
  CompanyInput,
  InviteInput,
  ListActivityQuery,
  ListCompaniesQuery,
  ListRestoresQuery,
  NewCompanyInput,
  PlanInput,
} from "./platform.schema.js";
import * as service from "./platform.service.js";
import * as restores from "./restores.service.js";

type WithBody<Body> = RequestHandler<Record<string, string>, unknown, Body>;
type ById<Body = unknown> = RequestHandler<{ id: string }, unknown, Body>;

export const listCompanies: RequestHandler = async (req, res) => {
  res.json(await service.listCompanies(req.query as unknown as ListCompaniesQuery));
};

export const getCompany: ById = async (req, res) => {
  res.json({ data: await service.getCompany(req.params.id) });
};

export const createCompany: WithBody<NewCompanyInput> = async (req, res) => {
  const data = await service.createCompany(currentPlatform(req), req.body, requestMeta(req));
  res.status(201).set("Cache-Control", "no-store").json({ data });
};

export const updateCompany: ById<CompanyInput> = async (req, res) => {
  await service.updateCompany(currentPlatform(req), req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};

const setStatus =
  (status: "ACTIVE" | "SUSPENDED"): ById<{ reason: string }> =>
  async (req, res) => {
    const { id } = req.params;
    await service.setStatus(currentPlatform(req), id, status, req.body.reason, requestMeta(req));
    res.status(204).end();
  };
export const activateCompany = setStatus("ACTIVE");
export const suspendCompany = setStatus("SUSPENDED");

export const inviteAdmin: ById<InviteInput> = async (req, res) => {
  const actor = currentPlatform(req);
  const data = await service.inviteAdmin(actor, req.params.id, req.body, requestMeta(req));
  res.status(201).set("Cache-Control", "no-store").json({ data });
};

export const openSupport: ById = async (req, res) => {
  await service.openSupport(currentPlatform(req), req.params.id, requestMeta(req));
  res.status(204).end();
};

export const closeSupport: RequestHandler = async (req, res) => {
  await service.closeSupport(currentPlatform(req), requestMeta(req));
  res.status(204).end();
};

export const listPlans: RequestHandler = async (_req, res) => {
  res.json({ data: await service.listPlans() });
};

export const createPlan: WithBody<PlanInput> = async (req, res) => {
  await service.savePlan(currentPlatform(req), null, req.body, requestMeta(req));
  res.status(204).end();
};

export const updatePlan: ById<PlanInput> = async (req, res) => {
  await service.savePlan(currentPlatform(req), req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};

export const deletePlan: ById = async (req, res) => {
  await service.deletePlan(currentPlatform(req), req.params.id, requestMeta(req));
  res.status(204).end();
};

export const listActivity: RequestHandler = async (req, res) => {
  res.json(await service.listActivity(req.query as unknown as ListActivityQuery));
};

export const listRestores: RequestHandler = async (req, res) => {
  res.json(await restores.listRestores(req.query as unknown as ListRestoresQuery));
};

export const approveRestore: ById = async (req, res) => {
  await restores.approveRestore(currentPlatform(req), req.params.id, requestMeta(req));
  res.status(202).end();
};

export const rejectRestore: ById<{ reason: string }> = async (req, res) => {
  const { id } = req.params;
  await restores.rejectRestore(currentPlatform(req), id, req.body.reason, requestMeta(req));
  res.status(204).end();
};

export const getHealth: RequestHandler = async (_req, res) => {
  res.json({ data: await service.getHealth() });
};
