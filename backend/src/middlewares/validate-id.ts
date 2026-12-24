import type { RequestHandler } from "express";
import { z } from "zod";

const idParams = z.object({ id: z.uuid() });

/** For routes with an `:id`. */
export const validateId: RequestHandler = (req, _res, next) => {
  idParams.parse(req.params);
  next();
};
