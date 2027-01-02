import { Router } from "express";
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
import { addPrintRoute } from "../../services/print/print-route.js";
import { printOrder } from "./order.print.js";
import {
  type ListOrdersQuery,
  listOrdersSchema,
  type NewDirectPurchaseInput,
  newDirectPurchaseSchema,
  newOrderSchema,
  orderSchema,
  type PayPurchaseInput,
  payPurchaseSchema,
} from "./purchase-orders.schema.js";
import * as service from "./purchase-orders.service.js";
import { orderColumns } from "./purchase-orders.sheet.js";

export const purchaseOrdersRoutes = Router();
const router = purchaseOrdersRoutes;
const approve = "purchaseOrders.approve";

router.use(authenticate);
router.get(
  "/export",
  requirePermission("purchaseOrders.export"),
  validateQuery(listOrdersSchema),
  async (req, res) => {
    const auth = currentAuth(req);
    const query = req.query as unknown as ListOrdersQuery;
    const { data } = await service.listOrders(auth, query, { skip: 0, take: maxExportRows });
    await exportList(req, res, {
      name: "purchase-orders",
      title: { en: "Purchase orders", bn: "ক্রয় আদেশ" },
      language: query.language,
      columns: orderColumns(query.language, auth.permissions.includes("cost.view")),
      rows: data,
    });
  },
);
router.get(
  "/summary",
  requirePermission("purchaseOrders.view"),
  validateQuery(listOrdersSchema),
  async (req, res) => {
    res.json({
      data: await service.getPurchaseSummary(
        currentAuth(req),
        req.query as unknown as ListOrdersQuery,
      ),
    });
  },
);
router.post(
  "/direct",
  requirePermission("purchaseOrders.create"),
  validateBody(newDirectPurchaseSchema),
  async (req, res) => {
    const data = await service.createDirectPurchase(
      currentAuth(req),
      req.body as NewDirectPurchaseInput,
      requestMeta(req),
    );
    res.status(201).json({ data });
  },
);
router.post(
  "/:id/pay",
  requirePermission("supplierPayments.create"),
  validateId,
  validateBody(payPurchaseSchema),
  async (req, res) => {
    const data = await service.payPurchase(
      currentAuth(req),
      String(req.params.id),
      req.body as PayPurchaseInput,
      requestMeta(req),
    );
    res.status(201).json({ data });
  },
);
addDocumentRoutes(router, {
  permissions: { view: "purchaseOrders.view", create: "purchaseOrders.create" },
  schemas: { list: listOrdersSchema, create: newOrderSchema, update: orderSchema },
  list: service.listOrders,
  get: service.getOrder,
  create: service.createOrder,
  update: service.updateOrder,
});
addPrintRoute(router, "purchaseOrder", "purchaseOrders.view", printOrder);
addAction(router, "submit", "purchaseOrders.create", (auth, id, meta) =>
  service.moveOrder(auth, id, "submit", undefined, meta),
);
addAction(router, "approve", approve, (auth, id, meta) =>
  service.moveOrder(auth, id, "approve", undefined, meta),
);
addReasonAction(router, "send-back", approve, (auth, id, reason, meta) =>
  service.moveOrder(auth, id, "send_back", reason, meta),
);
addReasonAction(router, "cancel", approve, (auth, id, reason, meta) =>
  service.moveOrder(auth, id, "cancel", reason, meta),
);
addReasonAction(router, "close", approve, (auth, id, reason, meta) =>
  service.moveOrder(auth, id, "close", reason, meta),
);
addAttachmentRoutes(router, "purchaseOrder", {
  view: "purchaseOrders.view",
  change: "purchaseOrders.create",
});
