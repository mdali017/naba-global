import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { AppError } from "../lib/errors.js";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

/** CSRF protection: browsers always send Origin with a change, and pages cannot fake it. */
export const requireTrustedOrigin: RequestHandler = (req, _res, next) => {
  const trusted = env.WEB_ORIGINS.includes(req.get("origin") ?? "");
  if (safeMethods.has(req.method) || trusted) next();
  else next(new AppError(403, "FORBIDDEN", "Request origin is not allowed"));
};
