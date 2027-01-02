import { Router } from "express";
import { authenticate, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { addImportRoutes } from "../../services/import.service.js";
import { openingSchema } from "../../services/ledger.service.js";
import {
  changeOpening,
  createDealer,
  deleteDealer,
  exportDealers,
  getDealer,
  getDealersSummary,
  listDealers,
  listExecutives,
  listOptions,
  listPlaces,
  updateDealer,
} from "./dealers.controller.js";
import { dealerSchema, listDealersSchema, newDealerSchema } from "./dealers.schema.js";
import { dealerImport } from "./dealers.sheet.js";

export const dealersRoutes = Router();

const view = requirePermission("dealers.view");
const change = requirePermission("dealers.create");
const query = validateQuery(listDealersSchema);

dealersRoutes.use(authenticate);
dealersRoutes.get("/", view, query, listDealers);
dealersRoutes.get("/summary", view, query, getDealersSummary);
dealersRoutes.get("/export", requirePermission("dealers.export"), query, exportDealers);
dealersRoutes.get("/options", view, listOptions);
dealersRoutes.get("/executives", view, listExecutives);
dealersRoutes.get("/places", view, listPlaces);
addImportRoutes(dealersRoutes, dealerImport);
dealersRoutes.post("/", change, validateBody(newDealerSchema), createDealer);
dealersRoutes.get("/:id", view, validateId, getDealer);
dealersRoutes.patch("/:id", change, validateId, validateBody(dealerSchema), updateDealer);
dealersRoutes.delete("/:id", change, validateId, deleteDealer);
dealersRoutes.post(
  "/:id/opening-balance",
  view,
  requirePermission("accounts.post"),
  validateId,
  validateBody(openingSchema),
  changeOpening,
);
