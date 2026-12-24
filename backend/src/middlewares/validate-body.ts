import type { RequestHandler } from "express";
import type { ZodType } from "zod";

/** Replaces req.body with the parsed value. Unknown fields are dropped by the schema. */
export const validateBody =
  (schema: ZodType): RequestHandler =>
  (req, _res, next) => {
    req.body = schema.parse(req.body);
    next();
  };
