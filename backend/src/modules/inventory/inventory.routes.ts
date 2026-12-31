import { type RequestHandler, Router } from "express";
import { maxExportRows } from "../../lib/pagination.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import { requestMeta } from "../../services/audit.service.js";
import {
  addAction,
  addDocumentRoutes,
  addReasonAction,
} from "../../services/document-routes.js";
import { exportList } from "../../services/export.service.js";
import { addImportRoutes } from "../../services/import.service.js";
import * as adjustments from "./adjustments.service.js";
import {
  adjustmentSchema,
  listAdjustmentsSchema,
  type ListStockQuery,
  listStockSchema,
  newAdjustmentSchema,
  type SetStockInput,
  setStockSchema,
  type StockCardQuery,
  stockCardSchema,
} from "./inventory.schema.js";
import { openingStockImport, stockColumns } from "./inventory.sheet.js";
import { getStockCard, getStockSummary, listStock } from "./stock.service.js";

export const inventoryRoutes = Router();
inventoryRoutes.use(authenticate);

const view = requirePermission("inventory.view");
const stockQuery = validateQuery(listStockSchema);

inventoryRoutes.get("/", view, stockQuery, async (req, res) => {
  res.json(await listStock(currentAuth(req), req.query as unknown as ListStockQuery));
});

inventoryRoutes.get("/summary", view, stockQuery, async (req, res) => {
  const { type } = req.query as unknown as ListStockQuery;
  res.json({ data: await getStockSummary(currentAuth(req), type) });
});

inventoryRoutes.post(
  "/set-stock",
  requirePermission("inventory.create"),
  requirePermission("inventory.approve"),
  validateBody(setStockSchema),
  async (req, res) => {
    const result = await adjustments.setStock(
      currentAuth(req),
      req.body as SetStockInput,
      requestMeta(req),
    );
    res.status(201).json({ data: result });
  },
);

inventoryRoutes.get("/export", requirePermission("inventory.export"), stockQuery, async (req, res) => {
  const auth = currentAuth(req);
  const query = req.query as unknown as ListStockQuery;
  const { data } = await listStock(auth, query, { skip: 0, take: maxExportRows });
  await exportList(req, res, {
    name: "inventory",
    title: { en: "Stock", bn: "মজুদ" },
    language: query.language,
    columns: stockColumns(query.language, auth.permissions.includes("cost.view")),
    rows: data,
  });
});

addImportRoutes(inventoryRoutes, openingStockImport);

const card: RequestHandler<{ id: string }> = async (req, res) => {
  const query = req.query as unknown as StockCardQuery;
  res.json(await getStockCard(currentAuth(req), req.params.id, query));
};
inventoryRoutes.get("/card/:id", view, validateId, validateQuery(stockCardSchema), card);

/** Opening stock, counts and write-offs. */
const router = Router();
const approve = "inventory.approve";

addDocumentRoutes(router, {
  permissions: { view: "inventory.view", create: "inventory.create" },
  schemas: { list: listAdjustmentsSchema, create: newAdjustmentSchema, update: adjustmentSchema },
  list: adjustments.listAdjustments,
  get: adjustments.getAdjustment,
  create: adjustments.createAdjustment,
  update: adjustments.updateAdjustment,
});
addAction(router, "submit", "inventory.create", (auth, id, meta) =>
  adjustments.moveAdjustment(auth, id, "submit", undefined, meta),
);
addAction(router, "cancel", "inventory.create", (auth, id, meta) =>
  adjustments.moveAdjustment(auth, id, "cancel", undefined, meta),
);
addAction(router, "approve", approve, adjustments.approveAdjustment);
addReasonAction(router, "send-back", approve, (auth, id, reason, meta) =>
  adjustments.moveAdjustment(auth, id, "send_back", reason, meta),
);
addReasonAction(router, "reverse", approve, adjustments.reverseAdjustment);
addAttachmentRoutes(router, "stockAdjustment", {
  view: "inventory.view",
  change: "inventory.create",
});
inventoryRoutes.use("/adjustments", router);
