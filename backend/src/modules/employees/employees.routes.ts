import { Router } from "express";
import { imageBody } from "../../lib/image.js";
import { authenticate, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { addImportRoutes } from "../../services/import.service.js";
import {
  createEmployee,
  deleteEmployee,
  deletePhoto,
  exportEmployees,
  getEmployee,
  getPhoto,
  listEmployees,
  listFreeUsers,
  updateEmployee,
  uploadPhoto,
} from "./employees.controller.js";
import { employeeSchema, listEmployeesSchema } from "./employees.schema.js";
import { employeeImport } from "./employees.sheet.js";

export const employeesRoutes = Router();

const view = requirePermission("employees.view");
const change = requirePermission("employees.create");
const query = validateQuery(listEmployeesSchema);

employeesRoutes.use(authenticate);
employeesRoutes.get("/", view, query, listEmployees);
employeesRoutes.get("/export", requirePermission("employees.export"), query, exportEmployees);
employeesRoutes.get("/free-users", change, listFreeUsers);
addImportRoutes(employeesRoutes, employeeImport);
employeesRoutes.post("/", change, validateBody(employeeSchema), createEmployee);
employeesRoutes.get("/:id", view, validateId, getEmployee);
employeesRoutes.patch("/:id", change, validateId, validateBody(employeeSchema), updateEmployee);
employeesRoutes.delete("/:id", change, validateId, deleteEmployee);
employeesRoutes.get("/:id/photo", view, validateId, getPhoto);
employeesRoutes.put("/:id/photo", change, validateId, imageBody, uploadPhoto);
employeesRoutes.delete("/:id/photo", change, validateId, deletePhoto);
