import type { RequestHandler } from "express";
import { currentAuth } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import type { ChangePasswordInput, LoginInput, SetPasswordInput } from "./auth.schema.js";
import * as authService from "./auth.service.js";
import * as passwordService from "./password.service.js";
import { clearSessionCookie, setSessionCookie } from "./session-cookie.js";

type BodyHandler<Body> = RequestHandler<Record<string, string>, unknown, Body>;

export const login: BodyHandler<LoginInput> = async (req, res) => {
  setSessionCookie(res, await authService.login(req.body, requestMeta(req)));
  res.status(204).end();
};

export const logout: RequestHandler = async (req, res) => {
  await authService.logout(currentAuth(req), requestMeta(req));
  clearSessionCookie(res);
  res.status(204).end();
};

export const changePassword: BodyHandler<ChangePasswordInput> = async (req, res) => {
  await passwordService.changeOwnPassword(currentAuth(req), req.body, requestMeta(req));
  res.status(204).end();
};

export const showPasswordLink: BodyHandler<{ token: string }> = async (req, res) => {
  const user = await passwordService.findLinkOwner(req.body.token);
  res.set("Cache-Control", "no-store").json({ data: user });
};

export const setPassword: BodyHandler<SetPasswordInput> = async (req, res) => {
  await passwordService.setPasswordWithLink(req.body, requestMeta(req));
  res.status(204).end();
};

export const me: RequestHandler = (req, res) => {
  const auth = currentAuth(req);
  res.set("Cache-Control", "no-store").json({
    data: {
      user: { id: auth.userId, name: auth.userName, email: auth.email },
      company: { id: auth.companyId, name: auth.companyName },
      role: { name: auth.roleName, key: auth.roleKey },
      permissions: auth.permissions,
    },
  });
};
