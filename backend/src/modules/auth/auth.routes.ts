import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { loginRateLimit } from "../../middlewares/login-rate-limit.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { login, logout, me } from "./auth.controller.js";
import { loginSchema } from "./auth.schema.js";

export const authRoutes = Router();

authRoutes.post("/login", validateBody(loginSchema), ...loginRateLimit, login);
authRoutes.post("/logout", authenticate, logout);
authRoutes.get("/me", authenticate, me);
