import { Router } from "express";
import { imageBody } from "../../lib/image.js";
import { authenticate, requirePermission } from "../../middlewares/authenticate.js";
import { validateBody } from "../../middlewares/validate-body.js";
import { validateId } from "../../middlewares/validate-params.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { addImportRoutes } from "../../services/import.service.js";
import {
  createProduct,
  deleteImage,
  deleteProduct,
  exportProducts,
  getImage,
  getProduct,
  getProductsSummary,
  listOptions,
  listPrices,
  listProducts,
  updateProduct,
  uploadImage,
} from "./products.controller.js";
import { listProductsSchema, productSchema } from "./products.schema.js";
import { productImport } from "./products.sheet.js";

export const productsRoutes = Router();

const view = requirePermission("products.view");
const change = requirePermission("products.create");
const query = validateQuery(listProductsSchema);

productsRoutes.use(authenticate);
productsRoutes.get("/", view, query, listProducts);
productsRoutes.get("/summary", view, query, getProductsSummary);
productsRoutes.get("/export", requirePermission("products.export"), query, exportProducts);
productsRoutes.get("/options", view, listOptions);
addImportRoutes(productsRoutes, productImport);
productsRoutes.post("/", change, validateBody(productSchema), createProduct);
productsRoutes.get("/:id", view, validateId, getProduct);
productsRoutes.patch("/:id", change, validateId, validateBody(productSchema), updateProduct);
productsRoutes.delete("/:id", change, validateId, deleteProduct);
productsRoutes.get("/:id/prices", view, validateId, listPrices);
productsRoutes.get("/:id/image", view, validateId, getImage);
productsRoutes.put("/:id/image", change, validateId, imageBody, uploadImage);
productsRoutes.delete("/:id/image", change, validateId, deleteImage);
