import { Router } from "express";
import { authenticate, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateParams } from "../../middlewares/validate-params.js";
import { createMaster, deleteMaster, listMasters, updateMaster } from "./masters.controller.js";
import { kindIdParams, kindParams, masterSchema } from "./masters.schema.js";

export const mastersRoutes = Router();

const change = requirePermission("settings.create");
const body = validateBody(masterSchema);

mastersRoutes.use(authenticate);
// Forms of every module offer these lists, so signing in is enough to read them.
mastersRoutes.get("/:kind", validateParams(kindParams), listMasters);
mastersRoutes.post("/:kind", change, validateParams(kindParams), body, createMaster);
mastersRoutes.patch("/:kind/:id", change, validateParams(kindIdParams), body, updateMaster);
mastersRoutes.delete("/:kind/:id", change, validateParams(kindIdParams), deleteMaster);
