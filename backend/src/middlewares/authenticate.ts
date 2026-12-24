import type { Request, RequestHandler } from "express";
import type { Permission } from "../config/permissions.js";
import { AppError } from "../lib/errors.js";
import type { AuthContext } from "../modules/auth/auth.repository.js";
import { resolveSession } from "../modules/auth/auth.service.js";
import { readSessionCookie } from "../modules/auth/session-cookie.js";

declare module "express-serve-static-core" {
  interface Request {
    auth?: AuthContext;
  }
}

/** Rejects visitors without a valid session and puts who they are on req.auth. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = readSessionCookie(req);
  req.auth = token ? await resolveSession(token) : undefined;
  if (!req.auth) throw new AppError(401, "UNAUTHENTICATED", "Sign in first");
  next();
};

/** The signed-in user. The company always comes from here, never from the request. */
export function currentAuth(req: Request): AuthContext {
  if (!req.auth) throw new AppError(401, "UNAUTHENTICATED", "Sign in first");
  return req.auth;
}

/** Use after `authenticate`. */
export const requirePermission =
  (permission: Permission): RequestHandler =>
  (req, _res, next) => {
    if (currentAuth(req).permissions.includes(permission)) next();
    else next(new AppError(403, "FORBIDDEN", `Needs permission ${permission}`));
  };
