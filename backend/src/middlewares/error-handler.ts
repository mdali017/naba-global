import type { ErrorRequestHandler } from "express";
import { z, ZodError } from "zod";
import { AppError } from "../lib/errors.js";
import { isForeignKeyViolation, isUniqueViolation } from "../lib/prisma.js";

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (error instanceof ZodError) {
    return new AppError(422, "VALIDATION_FAILED", "Validation failed", z.flattenError(error));
  }

  // The last line of defence of the database, such as against a supplier of another company or an
  // id that is in use there. Modules that can say more about it do so before it gets here.
  if (isUniqueViolation(error)) return new AppError(409, "CONFLICT", "This exists already");
  if (isForeignKeyViolation(error)) {
    return new AppError(422, "VALIDATION_FAILED", "Something this points to does not exist");
  }

  // Errors raised by express.json() carry a 4xx status.
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 413) return new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
  if (typeof status === "number" && status >= 400 && status < 500) {
    return new AppError(status, "INVALID_REQUEST", "Request could not be read");
  }

  return new AppError(500, "INTERNAL_ERROR", "Something went wrong");
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const appError = toAppError(error);
  if (appError.status >= 500) req.log.error({ err: error }, "Unhandled error");
  else if (isUniqueViolation(error) || isForeignKeyViolation(error)) {
    req.log.warn({ err: error }, "Refused by the database");
  }

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      details: appError.details,
      requestId: req.id,
    },
  });
};
