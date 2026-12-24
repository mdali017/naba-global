import { Router } from "express";
import { authenticate, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { addImportRoutes } from "../../services/import.service.js";
import { openingSchema } from "../../services/ledger.service.js";
import {
  changeOpening,
  createSupplier,
  deleteSupplier,
  exportSuppliers,
  getSupplier,
  listOptions,
  listSuppliers,
  updateSupplier,
} from "./suppliers.controller.js";
import { listSuppliersSchema, newSupplierSchema, supplierSchema } from "./suppliers.schema.js";
import { supplierImport } from "./suppliers.sheet.js";

export const suppliersRoutes = Router();

const view = requirePermission("suppliers.view");
const change = requirePermission("suppliers.create");
const query = validateQuery(listSuppliersSchema);

suppliersRoutes.use(authenticate);
suppliersRoutes.get("/", view, query, listSuppliers);
suppliersRoutes.get("/export", requirePermission("suppliers.export"), query, exportSuppliers);
suppliersRoutes.get("/options", view, listOptions);
addImportRoutes(suppliersRoutes, supplierImport);
suppliersRoutes.post("/", change, validateBody(newSupplierSchema), createSupplier);
suppliersRoutes.get("/:id", view, validateId, getSupplier);
suppliersRoutes.patch("/:id", change, validateId, validateBody(supplierSchema), updateSupplier);
suppliersRoutes.delete("/:id", change, validateId, deleteSupplier);
suppliersRoutes.post(
  "/:id/opening-balance",
  view,
  requirePermission("accounts.post"),
  validateId,
  validateBody(openingSchema),
  changeOpening,
);
