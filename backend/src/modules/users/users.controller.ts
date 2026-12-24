import type { RequestHandler } from "express";
import { currentAuth } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import type { ListUsersQuery, UserInput } from "./users.schema.js";
import * as usersService from "./users.service.js";

type ById<Body = unknown> = RequestHandler<{ id: string }, unknown, Body>;

export const listUsers: RequestHandler = async (req, res) => {
  // validateQuery has already replaced the raw text values.
  const query = req.query as unknown as ListUsersQuery;
  res.json(await usersService.listUsers(currentAuth(req), query));
};

export const createUser: RequestHandler<Record<string, string>, unknown, UserInput> = async (
  req,
  res,
) => {
  const user = await usersService.createUser(currentAuth(req), req.body, requestMeta(req));
  res.status(201).set("Cache-Control", "no-store").json({ data: user });
};

export const updateUser: ById<UserInput> = async (req, res) => {
  await usersService.updateUser(currentAuth(req), req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};

const setActive =
  (active: boolean): ById =>
  async (req, res) => {
    await usersService.setUserActive(currentAuth(req), req.params.id, active, requestMeta(req));
    res.status(204).end();
  };

export const activateUser = setActive(true);
export const deactivateUser = setActive(false);

export const resetPassword: ById = async (req, res) => {
  const link = await usersService.resetPassword(currentAuth(req), req.params.id, requestMeta(req));
  res.status(201).set("Cache-Control", "no-store").json({ data: link });
};
