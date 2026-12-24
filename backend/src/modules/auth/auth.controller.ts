import type { Request, RequestHandler } from "express";
import { currentActor, currentPlatform } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import type { ChangePasswordInput, LoginInput, SetPasswordInput } from "./auth.schema.js";
import type { AuthContext } from "./auth.repository.js";
import * as authService from "./auth.service.js";
import * as passwordService from "./password.service.js";
import { clearSessionCookie, setSessionCookie } from "./session-cookie.js";

type BodyHandler<Body> = RequestHandler<Record<string, string>, unknown, Body>;

export const login: BodyHandler<LoginInput> = async (req, res) => {
  setSessionCookie(res, await authService.login(req.body, requestMeta(req)));
  res.status(204).end();
};

export const logout: RequestHandler = async (req, res) => {
  await authService.logout(currentActor(req), requestMeta(req));
  clearSessionCookie(res);
  res.status(204).end();
};

export const changePassword: BodyHandler<ChangePasswordInput> = async (req, res) => {
  await passwordService.changeOwnPassword(currentActor(req), req.body, requestMeta(req));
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
  const { auth } = req;
  res.set("Cache-Control", "no-store").json({ data: auth ? memberView(auth) : platformView(req) });
};

const memberView = (auth: AuthContext) => ({
  platform: false,
  user: { id: auth.userId, name: auth.userName, email: auth.email },
  company: { id: auth.companyId, name: auth.companyName, logoId: auth.logoId },
  role: { name: auth.roleName, key: auth.roleKey },
  permissions: auth.permissions,
  assignedOnly: auth.assignedOnly,
  access: auth.access,
  paidUntil: auth.paidUntil,
  isSupport: auth.isSupport,
});

function platformView(req: Request) {
  const { userId, userName, email } = currentPlatform(req);
  return {
    platform: true,
    user: { id: userId, name: userName, email },
    company: { id: "", name: "Platform", logoId: null },
    role: { name: "Platform Super Admin", key: "platform" },
    permissions: [],
    access: "full",
    paidUntil: null,
    isSupport: false,
  };
}
