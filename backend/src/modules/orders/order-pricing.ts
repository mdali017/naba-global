import { AppError } from "../../lib/errors.js";
import { costText, Decimal, moneyText, roundMoney } from "../../lib/money.js";
import type { Db } from "../../lib/prisma.js";
import { itemError } from "../../services/item-error.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope } from "../dealers/dealers.repository.js";
import { type PriceLine, priceOrder } from "../pricing/pricing.math.js";
import { discountRulesFor, getSalesSettings, taxRatesOn } from "../pricing/pricing.service.js";
import { loadItems } from "../products/item-units.js";
import type { OrderInput } from "./orders.schema.js";

/** Matches nothing, for dealers without a price list. */
const noList = "00000000-0000-0000-0000-000000000000";

/** What can be sold. */
export const sellableTypes = ["FINISHED_GOOD", "TRADING_GOOD"] as const;

async function findDealer(db: Db, auth: AuthContext, id: string) {
  const dealer = await db.dealer.findFirst({
    where: { AND: [dealerScope(auth), { id, isActive: true }] },
    select: {
      id: true,
      name: true,
      priceListId: true,
      creditMode: true,
      creditDays: true,
      salesExecutiveId: true,
      deliveryAddress: true,
      billingAddress: true,
    },
  });
  if (!dealer) throw new AppError(422, "VALIDATION_FAILED", "Unknown or inactive dealer");
  return dealer;
}

/** Works out what an order costs, from the price list, the discount rules and the VAT rates. */
export async function priceInput(db: Db, auth: AuthContext, input: OrderInput) {
  const { companyId } = auth;
  const { lines, date } = input;
  const dealer = await findDealer(db, auth, input.dealerId);
  const settings = await getSalesSettings(db, companyId);
  const { factors } = await loadItems(db, companyId, lines, sellableTypes);
  const items = new Map(
    (
      await db.item.findMany({
        where: { companyId, id: { in: lines.map((line) => line.itemId) } },
        select: {
          id: true,
          categoryId: true,
          taxCode: true,
          dealerPrice: true,
          listPrices: { where: { listId: dealer.priceListId ?? noList }, select: { price: true } },
        },
      })
    ).map((item) => [item.id, item]),
  );
  const byHand = [input.discount, ...lines.map((line) => line.discount)];
  if (!settings.discountEnabled && byHand.some((amount) => Number(amount) > 0)) {
    throw new AppError(409, "SWITCHED_OFF", "Discounts are switched off");
  }
  const rules = settings.discountEnabled
    ? await discountRulesFor(db, companyId, dealer.id, date)
    : [];
  const rates = await taxRatesOn(db, companyId, date);

  const priceLines: (PriceLine & { listPrice: Decimal; taxCode: string | null })[] = [];
  for (const [index, line] of lines.entries()) {
    const item = items.get(line.itemId)!;
    const factor = factors[index]!;
    const listPrice = roundMoney(
      new Decimal(item.listPrices[0]?.price ?? item.dealerPrice).times(factor),
    );
    if (line.unitPrice === null && listPrice.isZero()) {
      throw await itemError(db, companyId, item.id, "PRICE_MISSING", "This item has no price");
    }
    // VAT that is forgotten is worse than an order that has to wait for the item's code.
    const taxCode = settings.vatEnabled ? item.taxCode : null;
    const taxRate = taxCode ? rates.get(taxCode) : undefined;
    if (settings.vatEnabled && !taxRate) {
      throw await itemError(db, companyId, item.id, "TAX_MISSING", "No VAT rate for this item");
    }
    priceLines.push({
      itemId: item.id,
      categoryId: item.categoryId,
      quantity: line.quantity,
      factor,
      listPrice,
      unitPrice: line.unitPrice === null ? listPrice : new Decimal(line.unitPrice),
      manualDiscount: line.discount,
      taxCode,
      taxRate: new Decimal(taxRate ?? 0),
    });
  }

  const priced = priceOrder(priceLines, {
    pricesIncludeVat: settings.vatEnabled && settings.pricesIncludeVat,
    rules,
    orderDiscount: input.discount,
    transportCharge: input.transportCharge,
  });
  if (priced.tooLarge) {
    const { itemId } = priced.tooLarge;
    if (itemId) {
      throw await itemError(db, companyId, itemId, "DISCOUNT_TOO_LARGE", "More than the price");
    }
    throw new AppError(409, "DISCOUNT_TOO_LARGE", "More than the price of the order");
  }

  return {
    dealer,
    settings,
    priced,
    lines: priced.lines.map((amounts, index) => {
      const { listPrice, unitPrice, factor, taxCode, taxRate } = priceLines[index]!;
      return {
        itemId: lines[index]!.itemId,
        unitId: lines[index]!.unitId,
        quantity: lines[index]!.quantity,
        position: index,
        factor: costText(factor),
        listPrice: moneyText(listPrice),
        unitPrice: moneyText(unitPrice),
        manualDiscount: moneyText(lines[index]!.discount),
        grossAmount: moneyText(amounts.gross),
        discountAmount: moneyText(amounts.discount),
        netAmount: moneyText(amounts.net),
        taxCode,
        taxRate: moneyText(taxRate),
        taxAmount: moneyText(amounts.tax),
      };
    }),
    totals: {
      pricesIncludeVat: settings.vatEnabled && settings.pricesIncludeVat,
      orderDiscount: moneyText(input.discount),
      transportCharge: moneyText(input.transportCharge),
      overDiscounted: priced.manualPercent.gt(settings.maxDiscount),
      grossAmount: moneyText(priced.gross),
      discountAmount: moneyText(priced.discount),
      netAmount: moneyText(priced.net),
      taxAmount: moneyText(priced.tax),
      total: moneyText(priced.total),
    },
  };
}
