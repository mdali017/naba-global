import type { RequestHandler } from "express";
import type { DocumentType } from "../../config/documents.js";
import { readImage } from "../../lib/image.js";
import { currentAuth } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import { sendFile } from "../../services/file.service.js";
import type {
  ModulesInput,
  NumberingInput,
  ProfileInput,
  SupportInput,
} from "./settings.schema.js";
import * as settingsService from "./settings.service.js";

export const getProfile: RequestHandler = async (req, res) => {
  res.json({ data: await settingsService.getProfile(currentAuth(req).companyId) });
};

export const updateProfile: RequestHandler<Record<string, string>, unknown, ProfileInput> = async (
  req,
  res,
) => {
  await settingsService.updateProfile(currentAuth(req), req.body, requestMeta(req));
  res.status(204).end();
};

export const getLogo: RequestHandler = async (req, res) => {
  const { companyId, logoId } = currentAuth(req);
  await sendFile(res, companyId, logoId);
};

export const uploadLogo: RequestHandler = async (req, res) => {
  await settingsService.replaceLogo(currentAuth(req), readImage(req.body), requestMeta(req));
  res.status(204).end();
};

export const deleteLogo: RequestHandler = async (req, res) => {
  await settingsService.replaceLogo(currentAuth(req), null, requestMeta(req));
  res.status(204).end();
};

export const listNumbering: RequestHandler = async (req, res) => {
  res.json({ data: await settingsService.listNumbering(currentAuth(req).companyId) });
};

export const updateNumbering: RequestHandler<
  { type: DocumentType },
  unknown,
  NumberingInput
> = async (req, res) => {
  const { type } = req.params;
  await settingsService.updateNumbering(currentAuth(req), type, req.body, requestMeta(req));
  res.status(204).end();
};

type WithBody<Body> = RequestHandler<Record<string, string>, unknown, Body>;

export const getModules: RequestHandler = async (req, res) => {
  res.json({ data: await settingsService.getModules(currentAuth(req).companyId) });
};

export const updateModules: WithBody<ModulesInput> = async (req, res) => {
  await settingsService.updateModules(currentAuth(req), req.body, requestMeta(req));
  res.status(204).end();
};

export const listSupportGrants: RequestHandler = async (req, res) => {
  res.json({ data: await settingsService.listSupportGrants(currentAuth(req).companyId) });
};

export const grantSupport: WithBody<SupportInput> = async (req, res) => {
  await settingsService.grantSupport(currentAuth(req), req.body, requestMeta(req));
  res.status(204).end();
};

export const revokeSupport: RequestHandler<{ id: string }> = async (req, res) => {
  await settingsService.revokeSupport(currentAuth(req), req.params.id, requestMeta(req));
  res.status(204).end();
};
