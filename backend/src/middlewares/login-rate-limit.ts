import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../lib/errors.js";
import { currentActor } from "./authenticate.js";

const shared = {
  windowMs: 15 * 60_000,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) =>
    next(new AppError(429, "TOO_MANY_ATTEMPTS", "Too many failed sign-ins, try again later")),
} satisfies Parameters<typeof rateLimit>[0];

/** Use after `authenticateAny`. Stops someone at an open session from guessing the current password. */
export const passwordChangeRateLimit = rateLimit({
  ...shared,
  limit: 8,
  keyGenerator: (req) => currentActor(req).userId,
});

/** Counts failed sign-ins only: per account from one address, and per address overall. */
export const loginRateLimit = [
  rateLimit({ ...shared, limit: 50 }),
  rateLimit({
    ...shared,
    limit: 8,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? "")}|${req.body.email}`,
  }),
];
