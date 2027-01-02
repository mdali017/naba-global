import { type RequestHandler, Router } from "express";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { addAttachmentRoutes } from "../../services/attachment.service.js";
import { requestMeta } from "../../services/audit.service.js";
import { addAction, addDocumentRoutes, addReasonAction } from "../../services/document-routes.js";
import {
  type AccountInput,
  accountSchema,
  type BookQuery,
  bookSchema,
  type CloseInput,
  closeSchema,
  type ListJournalsQuery,
  listJournalsSchema,
  listVouchersSchema,
  matchSchema,
  newVoucherSchema,
  voucherSchema,
} from "./accounts.schema.js";
import * as books from "./books.service.js";
import * as closing from "./closing.service.js";
import * as expenses from "./expenses.service.js";
import * as vouchers from "./vouchers.service.js";

export const accountsRoutes = Router();
const router = accountsRoutes;
type ById = RequestHandler<{ id: string }>;
const view = requirePermission("accounts.view");
const approve = requirePermission("accounts.approve");

router.use(authenticate);
router.get("/chart", view, async (req, res) => {
  res.json({ data: await books.listAccounts(currentAuth(req)) });
});
router.post("/chart", approve, validateBody(accountSchema), async (req, res) => {
  const input = req.body as AccountInput;
  const data = await books.saveAccount(currentAuth(req), undefined, input, requestMeta(req));
  res.status(201).json({ data });
});
const updateAccount: ById = async (req, res) => {
  const input = req.body as AccountInput;
  await books.saveAccount(currentAuth(req), req.params.id, input, requestMeta(req));
  res.status(204).end();
};
router.patch("/chart/:id", approve, validateId, validateBody(accountSchema), updateAccount);

router.get("/book", view, validateQuery(bookSchema), async (req, res) => {
  const query = req.query as unknown as BookQuery;
  res.json({ data: await books.getBook(currentAuth(req), query) });
});
const match: ById = async (req, res) => {
  const { matched } = req.body as { matched: boolean };
  await books.matchLine(currentAuth(req), req.params.id, matched, requestMeta(req));
  res.status(204).end();
};
router.post(
  "/book/:id/match",
  requirePermission("accounts.post"),
  validateId,
  validateBody(matchSchema),
  match,
);

router.get("/journals", view, validateQuery(listJournalsSchema), async (req, res) => {
  const query = req.query as unknown as ListJournalsQuery;
  res.json(await books.listJournals(currentAuth(req), query));
});

router.get("/closing", view, async (req, res) => {
  res.json({ data: await closing.getClosing(currentAuth(req)) });
});
router.post("/closing", approve, validateBody(closeSchema), async (req, res) => {
  await closing.closeBooks(currentAuth(req), req.body as CloseInput, requestMeta(req));
  res.status(204).end();
});

router.get("/expenses/categories", view, async (req, res) => {
  res.json({ data: await expenses.listExpenseCategories(currentAuth(req)) });
});
router.post(
  "/expenses/categories",
  requirePermission("accounts.create"),
  validateBody(expenses.quickCategorySchema),
  async (req, res) => {
    const data = await expenses.createExpenseCategory(
      currentAuth(req),
      req.body as expenses.QuickCategoryInput,
      requestMeta(req),
    );
    res.status(201).json({ data });
  },
);
router.post(
  "/expenses",
  requirePermission("accounts.create"),
  requirePermission("accounts.post"),
  validateBody(expenses.quickExpenseSchema),
  async (req, res) => {
    const data = await expenses.createQuickExpense(
      currentAuth(req),
      req.body as expenses.QuickExpenseInput,
      requestMeta(req),
    );
    res.status(201).json({ data });
  },
);

const entries = Router();
addDocumentRoutes(entries, {
  permissions: { view: "accounts.view", create: "accounts.create" },
  schemas: { list: listVouchersSchema, create: newVoucherSchema, update: voucherSchema },
  list: vouchers.listVouchers,
  get: vouchers.getVoucher,
  create: vouchers.createVoucher,
  update: vouchers.updateVoucher,
});
addAction(entries, "approve", "accounts.post", vouchers.approveVoucher);
addReasonAction(entries, "reject", "accounts.post", (auth, id, reason, meta) =>
  vouchers.endVoucher(auth, id, "reject", reason, meta),
);
addReasonAction(entries, "reverse", "accounts.reverse", (auth, id, reason, meta) =>
  vouchers.endVoucher(auth, id, "reverse", reason, meta),
);
// The proof of an expense.
addAttachmentRoutes(entries, "voucher", { view: "accounts.view", change: "accounts.create" });
router.use("/entries", entries);
