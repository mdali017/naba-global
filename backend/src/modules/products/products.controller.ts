import type { RequestHandler } from "express";
import { readImage } from "../../lib/image.js";
import { currentAuth } from "../../middlewares/authenticate.js";
import { exportList } from "../../services/export.service.js";
import { requestMeta } from "../../services/audit.service.js";
import { sendFile } from "../../services/file.service.js";
import type { ListProductsQuery, ProductInput } from "./products.schema.js";
import * as productsService from "./products.service.js";
import { productColumns } from "./products.sheet.js";

type ById<Body = unknown> = RequestHandler<{ id: string }, unknown, Body>;

export const listProducts: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListProductsQuery;
  res.json(await productsService.listProducts(currentAuth(req), query));
};

export const getProductsSummary: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListProductsQuery;
  res.json({ data: await productsService.getProductsSummary(currentAuth(req), query) });
};

export const exportProducts: RequestHandler = async (req, res) => {
  const auth = currentAuth(req);
  const query = req.query as unknown as ListProductsQuery;
  await exportList(req, res, {
    name: "products",
    title: { en: "Products", bn: "পণ্য" },
    language: query.language,
    columns: productColumns(query.language, auth.permissions.includes("cost.view")),
    rows: await productsService.exportProducts(auth, query),
  });
};

export const listOptions: RequestHandler = async (req, res) => {
  res.json({ data: await productsService.listOptions(currentAuth(req)) });
};

export const getProduct: ById = async (req, res) => {
  res.json({ data: await productsService.getProduct(currentAuth(req), req.params.id) });
};

export const listPrices: ById = async (req, res) => {
  res.json({ data: await productsService.listPrices(currentAuth(req), req.params.id) });
};

export const createProduct: RequestHandler<Record<string, string>, unknown, ProductInput> = async (
  req,
  res,
) => {
  const data = await productsService.createProduct(currentAuth(req), req.body, requestMeta(req));
  res.status(201).json({ data });
};

export const updateProduct: ById<ProductInput> = async (req, res) => {
  await productsService.updateProduct(currentAuth(req), req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};

export const deleteProduct: ById = async (req, res) => {
  await productsService.deleteProduct(currentAuth(req), req.params.id, requestMeta(req));
  res.status(204).end();
};

export const getImage: ById = async (req, res) => {
  const auth = currentAuth(req);
  await sendFile(res, auth.companyId, await productsService.getImageId(auth, req.params.id));
};

export const uploadImage: ById = async (req, res) => {
  const image = readImage(req.body);
  await productsService.replaceImage(currentAuth(req), req.params.id, image, requestMeta(req));
  res.status(204).end();
};

export const deleteImage: ById = async (req, res) => {
  await productsService.replaceImage(currentAuth(req), req.params.id, null, requestMeta(req));
  res.status(204).end();
};
