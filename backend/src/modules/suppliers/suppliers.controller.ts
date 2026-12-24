import type { RequestHandler } from "express";
import { maxExportRows } from "../../lib/pagination.js";
import { currentAuth } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import { exportList } from "../../services/export.service.js";
import type { OpeningInput } from "../../services/ledger.service.js";
import { findSupplierOptions } from "./suppliers.repository.js";
import type { ListSuppliersQuery, NewSupplierInput, SupplierInput } from "./suppliers.schema.js";
import * as suppliersService from "./suppliers.service.js";
import { supplierColumns } from "./suppliers.sheet.js";

type ById<Body = unknown> = RequestHandler<{ id: string }, unknown, Body>;
type NewBody = RequestHandler<Record<string, string>, unknown, NewSupplierInput>;

export const listSuppliers: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListSuppliersQuery;
  res.json(await suppliersService.listSuppliers(currentAuth(req), query));
};

export const exportSuppliers: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListSuppliersQuery;
  const page = { skip: 0, take: maxExportRows };
  const { data } = await suppliersService.listSuppliers(currentAuth(req), query, page);
  await exportList(req, res, {
    name: "suppliers",
    title: { en: "Suppliers", bn: "সরবরাহকারী" },
    language: query.language,
    columns: supplierColumns,
    rows: data,
  });
};

/** Every active supplier, for the forms that pick one. */
export const listOptions: RequestHandler = async (req, res) => {
  res.json({ data: await findSupplierOptions(currentAuth(req).companyId) });
};

export const getSupplier: ById = async (req, res) => {
  res.json({ data: await suppliersService.getSupplier(currentAuth(req), req.params.id) });
};

export const createSupplier: NewBody = async (req, res) => {
  const data = await suppliersService.createSupplier(currentAuth(req), req.body, requestMeta(req));
  res.status(201).json({ data });
};

export const updateSupplier: ById<SupplierInput> = async (req, res) => {
  const auth = currentAuth(req);
  await suppliersService.updateSupplier(auth, req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};

export const deleteSupplier: ById = async (req, res) => {
  await suppliersService.deleteSupplier(currentAuth(req), req.params.id, requestMeta(req));
  res.status(204).end();
};

export const changeOpening: ById<OpeningInput> = async (req, res) => {
  const auth = currentAuth(req);
  await suppliersService.changeOpening(auth, req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};
