import { Router } from "express";
import { maxExportRows } from "../../lib/pagination.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import { addAction, addDocumentRoutes, addReasonAction } from "../../services/document-routes.js";
import { exportList } from "../../services/export.service.js";
import { addPrintRoute } from "../../services/print/print-route.js";
import { printOrder } from "./order.print.js";
import {
  approveSchema,
  type ListOrdersQuery,
  listOrdersSchema,
  newOrderSchema,
  type OrderInput,
  orderSchema,
} from "./orders.schema.js";
import * as service from "./orders.service.js";
import { orderColumns } from "./orders.sheet.js";

export const ordersRoutes = Router();
const router = ordersRoutes;
const approve = "orders.approve";

router.use(authenticate);
router.get(
  "/export",
  requirePermission("orders.export"),
  validateQuery(listOrdersSchema),
  async (req, res) => {
    const query = req.query as unknown as ListOrdersQuery;
    const page = { skip: 0, take: maxExportRows };
    const { data } = await service.listOrders(currentAuth(req), query, page);
    await exportList(req, res, {
      name: "orders",
      title: { en: "Orders", bn: "অর্ডার" },
      language: query.language,
      columns: orderColumns(query.language),
      rows: data,
    });
  },
);
router.post(
  "/quote",
  requirePermission("orders.create"),
  validateBody(orderSchema),
  async (req, res) => {
    res.json({ data: await service.quoteOrder(currentAuth(req), req.body as OrderInput) });
  },
);
router.get(
  "/summary",
  requirePermission("orders.view"),
  validateQuery(listOrdersSchema),
  async (req, res) => {
    res.json({
      data: await service.getOrdersSummary(
        currentAuth(req),
        req.query as unknown as ListOrdersQuery,
      ),
    });
  },
);
addDocumentRoutes(router, {
  permissions: { view: "orders.view", create: "orders.create" },
  schemas: { list: listOrdersSchema, create: newOrderSchema, update: orderSchema },
  list: service.listOrders,
  get: service.getOrder,
  create: service.createOrder,
  update: service.updateOrder,
});
addAction(router, "submit", "orders.create", (auth, id, meta) =>
  service.moveOrder(auth, id, "submit", undefined, meta),
);
addAction(router, "approve", approve, service.approveOrder, approveSchema);
addReasonAction(router, "send-back", approve, (auth, id, reason, meta) =>
  service.moveOrder(auth, id, "send_back", reason, meta),
);
addReasonAction(router, "cancel", approve, (auth, id, reason, meta) =>
  service.moveOrder(auth, id, "cancel", reason, meta),
);
addReasonAction(router, "close", approve, (auth, id, reason, meta) =>
  service.moveOrder(auth, id, "close", reason, meta),
);
addPrintRoute(router, "order", "orders.view", printOrder);
addAttachmentRoutes(router, "order", { view: "orders.view", change: "orders.create" });
