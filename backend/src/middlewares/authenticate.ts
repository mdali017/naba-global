import type { Request, RequestHandler } from "express";
import type { Permission } from "../config/permissions.js";
import { AppError } from "../lib/errors.js";
import type { Actor, AuthContext, PlatformContext } from "../modules/auth/auth.repository.js";
import { resolvePlatformSession, resolveSession } from "../modules/auth/auth.service.js";
import { readSessionCookie } from "../modules/auth/session-cookie.js";

declare module "express-serve-static-core" {
  interface Request {
    auth?: AuthContext;
    platform?: PlatformContext;
  }
}

const signInFirst = () => new AppError(401, "UNAUTHENTICATED", "Sign in first");

/** Any signed-in account, of a company or of the platform. For signing out and the own password. */
export const authenticateAny: RequestHandler = async (req, _res, next) => {
  const token = readSessionCookie(req);
  if (token) {
    req.auth = await resolveSession(token);
    if (!req.auth) req.platform = await resolvePlatformSession(token);
  }
  if (!req.auth && !req.platform) throw signInFirst();
  next();
};

/** Rejects visitors without a valid session in a company and puts who they are on req.auth. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = readSessionCookie(req);
  req.auth = token ? await resolveSession(token) : undefined;
  if (!req.auth) throw signInFirst();
  // Records are never locked away: after the grace period they can still be read and exported.
  if (req.method !== "GET" && (req.auth.access === "readOnly" || req.auth.isSupport)) {
    throw new AppError(403, "READ_ONLY", "This company can only be read right now");
  }
  next();
};

/** Only the people who run the platform. */
export const authenticatePlatform: RequestHandler = async (req, _res, next) => {
  const token = readSessionCookie(req);
  req.platform = token ? await resolvePlatformSession(token) : undefined;
  if (!req.platform) throw signInFirst();
  next();
};

/** The signed-in user. The company always comes from here, never from the request. */
export function currentAuth(req: Request): AuthContext {
  if (!req.auth) throw signInFirst();
  return req.auth;
}

export function currentPlatform(req: Request): PlatformContext {
  if (!req.platform) throw signInFirst();
  return req.platform;
}

/** After `authenticateAny`. */
export function currentActor(req: Request): Actor {
  return req.auth ?? currentPlatform(req);
}

/** Use after `authenticate`. */
export const requirePermission =
  (permission: Permission): RequestHandler =>
  (req, _res, next) => {
    if (currentAuth(req).permissions.includes(permission)) next();
    else next(new AppError(403, "FORBIDDEN", `Needs permission ${permission}`));
  };
