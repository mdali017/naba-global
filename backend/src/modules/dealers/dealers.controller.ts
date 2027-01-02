import type { RequestHandler } from "express";
import { divisionList } from "../../config/districts.js";
import { maxExportRows } from "../../lib/pagination.js";
import { currentAuth } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import { exportList } from "../../services/export.service.js";
import type { OpeningInput } from "../../services/ledger.service.js";
import { findDealerOptions, findExecutives } from "./dealers.repository.js";
import type { DealerInput, ListDealersQuery, NewDealerInput } from "./dealers.schema.js";
import * as dealersService from "./dealers.service.js";
import { dealerColumns } from "./dealers.sheet.js";

type ById<Body = unknown> = RequestHandler<{ id: string }, unknown, Body>;

export const listDealers: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListDealersQuery;
  res.json(await dealersService.listDealers(currentAuth(req), query));
};

export const getDealersSummary: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListDealersQuery;
  res.json({ data: await dealersService.getDealersSummary(currentAuth(req), query) });
};

export const exportDealers: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListDealersQuery;
  const page = { skip: 0, take: maxExportRows };
  const { data } = await dealersService.listDealers(currentAuth(req), query, page);
  await exportList(req, res, {
    name: "dealers",
    title: { en: "Dealers", bn: "ডিলার" },
    language: query.language,
    columns: dealerColumns(query.language),
    rows: data,
  });
};

export const listExecutives: RequestHandler = async (req, res) => {
  res.json({ data: await findExecutives(currentAuth(req).companyId) });
};

export const listPlaces: RequestHandler = (_req, res) => {
  res.set("Cache-Control", "private, max-age=86400").json({ data: divisionList });
};

export const getDealer: ById = async (req, res) => {
  res.json({ data: await dealersService.getDealer(currentAuth(req), req.params.id) });
};

export const createDealer: RequestHandler<Record<string, string>, unknown, NewDealerInput> = async (
  req,
  res,
) => {
  const data = await dealersService.createDealer(currentAuth(req), req.body, requestMeta(req));
  res.status(201).json({ data });
};

export const updateDealer: ById<DealerInput> = async (req, res) => {
  await dealersService.updateDealer(currentAuth(req), req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};

export const listOptions: RequestHandler = async (req, res) => {
  res.json({ data: await findDealerOptions(currentAuth(req)) });
};

export const deleteDealer: ById = async (req, res) => {
  await dealersService.deleteDealer(currentAuth(req), req.params.id, requestMeta(req));
  res.status(204).end();
};

export const changeOpening: ById<OpeningInput> = async (req, res) => {
  await dealersService.changeOpening(currentAuth(req), req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};
