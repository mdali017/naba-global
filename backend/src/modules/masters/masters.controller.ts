import type { RequestHandler } from "express";
import { currentAuth } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import { type MasterInput, type MasterKindName, toKind } from "./masters.schema.js";
import * as mastersService from "./masters.service.js";

type OfKind<Body = unknown> = RequestHandler<{ kind: MasterKindName }, unknown, Body>;
type ById<Body = unknown> = RequestHandler<{ kind: MasterKindName; id: string }, unknown, Body>;

export const listMasters: OfKind = async (req, res) => {
  const { companyId } = currentAuth(req);
  res.json({ data: await mastersService.listMasters(companyId, toKind(req.params.kind)) });
};

export const createMaster: OfKind<MasterInput> = async (req, res) => {
  const kind = toKind(req.params.kind);
  const data = await mastersService.createMaster(currentAuth(req), kind, req.body, requestMeta(req));
  res.status(201).json({ data });
};

export const updateMaster: ById<MasterInput> = async (req, res) => {
  const { kind, id } = req.params;
  const auth = currentAuth(req);
  await mastersService.updateMaster(auth, toKind(kind), id, req.body, requestMeta(req));
  res.status(204).end();
};

export const deleteMaster: ById = async (req, res) => {
  const { kind, id } = req.params;
  await mastersService.deleteMaster(currentAuth(req), toKind(kind), id, requestMeta(req));
  res.status(204).end();
};
