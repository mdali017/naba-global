import type { RequestHandler } from "express";
import { z, type ZodType } from "zod";

export const validateParams =
  (schema: ZodType): RequestHandler =>
  (req, _res, next) => {
    schema.parse(req.params);
    next();
  };

/** For routes with an `:id`. */
export const validateId = validateParams(z.object({ id: z.uuid() }));
