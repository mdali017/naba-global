import { Router } from "express";
import { authenticate, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import {
  activateUser,
  createUser,
  deactivateUser,
  listUsers,
  resetPassword,
  updateUser,
} from "./users.controller.js";
import { listUsersSchema, userSchema } from "./users.schema.js";

export const usersRoutes = Router();

const manage = requirePermission("users.create");

usersRoutes.use(authenticate);
usersRoutes.get("/", requirePermission("users.view"), validateQuery(listUsersSchema), listUsers);
usersRoutes.post("/", manage, validateBody(userSchema), createUser);
usersRoutes.patch("/:id", manage, validateId, validateBody(userSchema), updateUser);
usersRoutes.post("/:id/activate", manage, validateId, activateUser);
usersRoutes.post("/:id/deactivate", manage, validateId, deactivateUser);
usersRoutes.post("/:id/password-link", manage, validateId, resetPassword);
