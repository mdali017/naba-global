import { Router } from "express";
import { authenticateAny } from "../../middlewares/authenticate.js";
import { loginRateLimit, passwordChangeRateLimit } from "../../middlewares/login-rate-limit.js";
import { validateBody } from "../../middlewares/validate-body.js";
import {
  changePassword,
  login,
  logout,
  me,
  setPassword,
  showPasswordLink,
} from "./auth.controller.js";
import {
  changePasswordSchema,
  loginSchema,
  passwordLinkSchema,
  setPasswordSchema,
} from "./auth.schema.js";

export const authRoutes = Router();

authRoutes.post("/login", validateBody(loginSchema), ...loginRateLimit, login);
authRoutes.post("/logout", authenticateAny, logout);
authRoutes.get("/me", authenticateAny, me);
authRoutes.post(
  "/change-password",
  authenticateAny,
  validateBody(changePasswordSchema),
  passwordChangeRateLimit,
  changePassword,
);

// Public: the secret in the link proves who is asking. It travels in the body, so it stays out of logs.
authRoutes.post("/password-link", validateBody(passwordLinkSchema), showPasswordLink);
authRoutes.post("/set-password", validateBody(setPasswordSchema), setPassword);
