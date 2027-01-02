import { randomUUID } from "node:crypto";
import type { PriceKind } from "../../generated/prisma/enums.js";
import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, quantityText, roundMoney } from "../../lib/money.js";
import { maxExportRows, pageMeta } from "../../lib/pagination.js";
import { type Db, isForeignKeyViolation, isUniqueViolation, prisma } from "../../lib/prisma.js";
import { auditChange, type RequestMeta } from "../../services/audit.service.js";
import { deleteFile, saveFile } from "../../services/file.service.js";
import { itemStock } from "../../services/stock.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { assertMasters } from "../masters/masters.service.js";
import * as repository from "./products.repository.js";
import { itemTypes, type ListProductsQuery, type ProductInput } from "./products.schema.js";

const maySeeCost = (auth: AuthContext) => auth.permissions.includes("cost.view");

/** Whoever neither buys nor produces sees only what can be sold. */
export const visibleTypes = (auth: AuthContext) =>
  auth.permissions.some((item) => item === "production.view" || item === "purchaseOrders.view")
    ? itemTypes
    : itemTypes.filter((type) => type === "FINISHED_GOOD" || type === "TRADING_GOOD");

const skuTaken = () => new AppError(409, "SKU_TAKEN", "Another product has this SKU");
const notFound = () => new AppError(404, "NOT_FOUND", "Product not found");

/** The cost is left out completely for users who may not see it. */
function present(auth: AuthContext, row: repository.ItemRow, stock: Awaited<ReturnType<typeof itemStock>>) {
  const { defaultCost, dealerPrice, mrp, minStock, ...rest } = row;
  const { quantity, reserved, available } = stock.get(row.id) ?? {
    quantity: 0,
    reserved: 0,
    available: 0,
  };
  return {
    ...rest,
    ...(maySeeCost(auth) && { defaultCost: costText(defaultCost) }),
    dealerPrice: moneyText(dealerPrice),
    mrp: moneyText(mrp),
    minStock: quantityText(minStock),
    stock: {
      quantity: quantityText(quantity),
      reserved: quantityText(reserved),
      available: quantityText(available),
    },
  };
}

export async function getProductsSummary(auth: AuthContext, query: ListProductsQuery) {
  const { companyId, permissions } = auth;
  const types = visibleTypes(auth);
  const { search, type, categoryId, brandId, status } = query;
  const contains = { contains: search, mode: "insensitive" } as const;
  const seesCost = maySeeCost(auth);
  const seesProfit = seesCost && permissions.includes("profit.view");

  const items = await prisma.item.findMany({
    where: {
      companyId,
      type: { in: type ? types.filter((item) => item === type) : types },
      categoryId,
      brandId,
      isActive: status ? status === "active" : undefined,
      OR: search ? [{ sku: contains }, { name: contains }] : undefined,
    },
    select: { id: true, type: true, isActive: true, defaultCost: true, dealerPrice: true, minStock: true },
  });

  const stock =
    items.length > 0
      ? await itemStock(
          prisma,
          companyId,
          items.map((item) => item.id),
        )
      : new Map<string, { quantity: Decimal; reserved: Decimal; available: Decimal; value: Decimal }>();

  let activeCount = 0;
  let inStockCount = 0;
  let outOfStockCount = 0;
  let lowStockCount = 0;
  let totalCostValue = new Decimal(0);
  let sellableCostValue = new Decimal(0);
  let dealerStockValue = new Decimal(0);

  for (const item of items) {
    if (item.isActive) activeCount += 1;
    const balance = stock.get(item.id);
    const qty = balance?.quantity ?? new Decimal(0);
    const available = balance?.available ?? new Decimal(0);
    if (qty.gt(0)) inStockCount += 1;
    else outOfStockCount += 1;
    if (available.lt(item.minStock)) lowStockCount += 1;
    if (qty.gt(0)) {
      const itemCost = seesCost ? roundMoney(qty.times(item.defaultCost)) : new Decimal(0);
      if (seesCost) totalCostValue = totalCostValue.plus(itemCost);
      // Only sellable goods have dealer prices, so raw materials & packaging never skew potential profit.
      if (item.type === "FINISHED_GOOD" || item.type === "TRADING_GOOD") {
        dealerStockValue = dealerStockValue.plus(roundMoney(qty.times(item.dealerPrice)));
        if (seesCost) sellableCostValue = sellableCostValue.plus(itemCost);
      }
    }
  }

  return {
    totalProducts: items.length,
    activeCount,
    inactiveCount: items.length - activeCount,
    inStockCount,
    outOfStockCount,
    lowStockCount,
    dealerStockValue: moneyText(dealerStockValue),
    ...(seesCost && { totalCostValue: moneyText(totalCostValue) }),
    ...(seesProfit && { expectedProfit: moneyText(dealerStockValue.minus(sellableCostValue)) }),
  };
}

export async function listProducts(auth: AuthContext, query: ListProductsQuery) {
  const { companyId } = auth;
  const { rows, total } = await repository.findItems(companyId, query, visibleTypes(auth));
  const stock = await itemStock(prisma, companyId, rows.map((row) => row.id));
  return { data: rows.map((row) => present(auth, row, stock)), meta: pageMeta(query, total) };
}

export async function exportProducts(auth: AuthContext, query: ListProductsQuery) {
  const page = { skip: 0, take: maxExportRows };
  const { rows } = await repository.findItems(auth.companyId, query, visibleTypes(auth), page);
  const stock = await itemStock(prisma, auth.companyId, rows.map((row) => row.id));
  return rows.map((row) => present(auth, row, stock));
}

/** Every active item with its units, for the forms that pick items. */
export async function listOptions(auth: AuthContext) {
  const rows = await prisma.item.findMany({
    where: { companyId: auth.companyId, isActive: true, type: { in: visibleTypes(auth) } },
    select: {
      id: true,
      sku: true,
      name: true,
      type: true,
      defaultCost: true,
      dealerPrice: true,
      size: { select: { name: true } },
      unit: { select: { id: true, name: true } },
      units: { select: { unit: { select: { id: true, name: true } } } },
    },
    orderBy: [{ name: "asc" }, { sku: "asc" }],
  });
  return rows.map(({ defaultCost, dealerPrice, size, unit, units, ...row }) => ({
    ...row,
    dealerPrice: moneyText(dealerPrice),
    size: size?.name ?? null,
    units: [unit, ...units.map((entry) => entry.unit)],
    ...(maySeeCost(auth) && { defaultCost: costText(defaultCost) }),
  }));
}

async function getVisible(auth: AuthContext, id: string) {
  const row = await repository.findItem(prisma, auth.companyId, id);
  if (!row || !visibleTypes(auth).includes(row.type)) throw notFound();
  return row;
}

export async function getProduct(auth: AuthContext, id: string) {
  const { units, listPrices, ...row } = await getVisible(auth, id);
  const stock = await itemStock(prisma, auth.companyId, [id]);
  return {
    ...present(auth, row, stock),
    units: units.map(({ factor, ...unit }) => ({ ...unit, factor: costText(factor) })),
    listPrices: listPrices.map(({ price, ...list }) => ({ ...list, price: moneyText(price) })),
  };
}

export const getImageId = async (auth: AuthContext, id: string) =>
  (await getVisible(auth, id)).imageId;

export async function listPrices(auth: AuthContext, id: string) {
  await getVisible(auth, id);
  const rows = await repository.findPrices(auth.companyId, id, maySeeCost(auth));
  return rows.map(({ price, kind, user, ...row }) => ({
    ...row,
    kind,
    price: kind === "COST" ? costText(price) : moneyText(price),
    changedBy: user.name,
  }));
}

function assertMayUse(auth: AuthContext, input: ProductInput) {
  if (input.defaultCost !== undefined && !maySeeCost(auth)) {
    throw new AppError(403, "FORBIDDEN", "Needs permission cost.view");
  }
}

const masterRefs = (input: ProductInput) =>
  [
    ["CATEGORY", input.categoryId],
    ["BRAND", input.brandId],
    ["SIZE", input.sizeId],
    ["SHADE", input.shadeId],
    ["UNIT", input.unitId],
    ...input.units.map((unit) => ["UNIT", unit.unitId] as const),
    ...input.listPrices.map((row) => ["PRICE_LIST", row.listId] as const),
  ] as Parameters<typeof assertMasters>[2];

const priceKinds = [
  ["COST", "defaultCost"],
  ["DEALER", "dealerPrice"],
  ["MRP", "mrp"],
] as const satisfies [PriceKind, keyof ProductInput][];

/** Adds products together. Also used by the import, so it needs few round trips. */
export async function insertProducts(db: Db, auth: AuthContext, inputs: ProductInput[]) {
  const { companyId, userId } = auth;
  await assertMasters(db, companyId, inputs.flatMap(masterRefs));
  const items = inputs.map((input) => ({ ...input, id: randomUUID() }));

  await db.item.createMany({
    data: items.map(({ units, listPrices, ...item }) => ({ ...item, companyId })),
  });
  await db.itemUnit.createMany({
    data: items.flatMap(({ id, units }) => units.map((unit) => ({ ...unit, companyId, itemId: id }))),
  });
  await db.itemListPrice.createMany({
    data: items.flatMap(({ id, listPrices }) =>
      listPrices.map((row) => ({ ...row, companyId, itemId: id })),
    ),
  });
  await db.itemPrice.createMany({
    data: items.flatMap((item) =>
      priceKinds.map(([kind, field]) => ({
        companyId,
        itemId: item.id,
        kind,
        price: item[field] ?? "0",
        changedBy: userId,
      })),
    ),
  });
  return items.map((item) => item.id);
}

export async function createProduct(auth: AuthContext, input: ProductInput, meta: RequestMeta) {
  assertMayUse(auth, input);
  try {
    return await prisma.$transaction(async (tx) => {
      const [id] = await insertProducts(tx, auth, [input]);
      await auditChange(tx, auth, meta, {
        action: "product.create",
        targetType: "product",
        targetId: id,
        after: await describe(tx, auth.companyId, id!),
      });
      return { id: id! };
    });
  } catch (error) {
    throw isUniqueViolation(error) ? skuTaken() : error;
  }
}

/** A product in words and plain text, for the audit log. */
async function describe(db: Db, companyId: string, id: string) {
  const row = await repository.findItem(db, companyId, id);
  if (!row) throw notFound();
  return {
    sku: row.sku,
    name: row.name,
    type: row.type,
    category: row.category?.name ?? null,
    brand: row.brand?.name ?? null,
    size: row.size?.name ?? null,
    shade: row.shade?.name ?? null,
    unit: row.unit.name,
    defaultCost: costText(row.defaultCost),
    dealerPrice: moneyText(row.dealerPrice),
    mrp: moneyText(row.mrp),
    minStock: quantityText(row.minStock),
    taxCode: row.taxCode,
    isActive: row.isActive,
    units: row.units.map(({ unit, factor }) => `${unit.name} = ${new Decimal(factor).toString()}`),
    listPrices: row.listPrices.map(({ list, price }) => `${list.name}: ${moneyText(price)}`),
  };
}

export async function updateProduct(
  auth: AuthContext,
  id: string,
  input: ProductInput,
  meta: RequestMeta,
) {
  assertMayUse(auth, input);
  const { companyId, userId } = auth;
  const { units, listPrices, ...item } = input;

  try {
    await prisma.$transaction(async (tx) => {
      await repository.lockItem(tx, companyId, id);
      const current = await repository.findItem(tx, companyId, id);
      if (!current) throw notFound();
      const before = await describe(tx, companyId, id);
      await assertMasters(tx, companyId, masterRefs(input));

      // Stock is counted in this unit and booked to the account of this type.
      const changesStock = item.unitId !== current.unit.id || item.type !== current.type;
      if (changesStock && (await repository.hasMoved(tx, companyId, id))) {
        throw new AppError(409, "ITEM_HAS_STOCK", "Unit and type are fixed once stock has moved");
      }

      const where = { companyId, itemId: id };
      await tx.item.update({ where: { companyId_id: { companyId, id } }, data: item });
      await tx.itemUnit.deleteMany({ where });
      await tx.itemUnit.createMany({ data: units.map((unit) => ({ ...unit, ...where })) });
      await tx.itemListPrice.deleteMany({ where });
      await tx.itemListPrice.createMany({ data: listPrices.map((row) => ({ ...row, ...where })) });
      await tx.itemPrice.createMany({
        data: priceKinds
          .filter(([, field]) => item[field] !== undefined && !current[field].equals(item[field]))
          .map(([kind, field]) => ({ ...where, kind, price: item[field]!, changedBy: userId })),
      });
      await auditChange(tx, auth, meta, {
        action: "product.update",
        targetType: "product",
        targetId: id,
        before,
        after: await describe(tx, companyId, id),
      });
    });
  } catch (error) {
    throw isUniqueViolation(error) ? skuTaken() : error;
  }
}

/** Only a product that was never used. Others are switched off, so their history stays. */
export async function deleteProduct(auth: AuthContext, id: string, meta: RequestMeta) {
  const { companyId } = auth;
  try {
    await prisma.$transaction(async (tx) => {
      const before = await describe(tx, companyId, id);
      const { imageId } = await tx.item.delete({
        where: { companyId_id: { companyId, id } },
        select: { imageId: true },
      });
      if (imageId) await deleteFile(tx, companyId, imageId);
      await auditChange(tx, auth, meta, {
        action: "product.delete",
        targetType: "product",
        targetId: id,
        before,
      });
    });
  } catch (error) {
    throw isForeignKeyViolation(error)
      ? new AppError(409, "IN_USE", "This product has been used")
      : error;
  }
}

export async function replaceImage(
  auth: AuthContext,
  id: string,
  image: { content: Buffer; contentType: string } | null,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  await prisma.$transaction(async (tx) => {
    await repository.lockItem(tx, companyId, id);
    const item = await repository.findItem(tx, companyId, id);
    if (!item) throw notFound();
    const imageId = image && (await saveFile(tx, companyId, image));
    await tx.item.update({ where: { companyId_id: { companyId, id } }, data: { imageId } });
    if (item.imageId) await deleteFile(tx, companyId, item.imageId);
    await auditChange(tx, auth, meta, {
      action: image ? "product.image" : "product.image_remove",
      targetType: "product",
      targetId: id,
      after: { name: item.name },
    });
  });
}
