import type { RequestHandler } from "express";
import type { ZodType } from "zod";

/** Replaces req.query with the parsed value. */
export const validateQuery =
  (schema: ZodType): RequestHandler =>
  (req, _res, next) => {
    // Express 5 defines req.query as a getter, so a plain assignment has no effect.
    Object.defineProperty(req, "query", { value: schema.parse(req.query), configurable: true });
    next();
  };
