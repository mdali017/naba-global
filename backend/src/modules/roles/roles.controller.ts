import type { RequestHandler } from "express";
import { permissionActions } from "../../config/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { currentAuth } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import { findRoles } from "./roles.repository.js";
import type { RoleInput } from "./roles.schema.js";
import * as rolesService from "./roles.service.js";

type ById<Body = unknown> = RequestHandler<{ id: string }, unknown, Body>;

export const listRoles: RequestHandler = async (req, res) => {
  res.json({ data: await findRoles(currentAuth(req).companyId) });
};

/** Every module with its actions, for the role form. */
export const listPermissions: RequestHandler = (_req, res) => {
  const data = Object.entries(permissionActions).map(([module, actions]) => ({ module, actions }));
  res.json({ data });
};

export const getRole: ById = async (req, res) => {
  const { companyId } = currentAuth(req);
  res.json({ data: await rolesService.getRole(prisma, companyId, req.params.id) });
};

export const createRole: RequestHandler<Record<string, string>, unknown, RoleInput> = async (
  req,
  res,
) => {
  const role = await rolesService.createRole(currentAuth(req), req.body, requestMeta(req));
  res.status(201).json({ data: role });
};

export const updateRole: ById<RoleInput> = async (req, res) => {
  await rolesService.updateRole(currentAuth(req), req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};

export const deleteRole: ById = async (req, res) => {
  await rolesService.deleteRole(currentAuth(req), req.params.id, requestMeta(req));
  res.status(204).end();
};
