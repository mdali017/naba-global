import { randomUUID } from "node:crypto";
import { allPermissions } from "../config/permissions.js";
import type { MasterKind } from "../generated/prisma/enums.js";
import { addDays, today } from "../lib/dates.js";
import { prisma } from "../lib/prisma.js";
import type { AuthContext } from "../modules/auth/auth.repository.js";
import { newDealerSchema } from "../modules/dealers/dealers.schema.js";
import { insertDealers } from "../modules/dealers/dealers.service.js";
import { employeeSchema } from "../modules/employees/employees.schema.js";
import { insertEmployees } from "../modules/employees/employees.service.js";
import { newReceiptSchema } from "../modules/goods-receipts/goods-receipts.schema.js";
import { createReceipt, postReceipt } from "../modules/goods-receipts/goods-receipts.service.js";
import {
  approveAdjustment,
  createAdjustment,
  moveAdjustment,
} from "../modules/inventory/adjustments.service.js";
import { productSchema } from "../modules/products/products.schema.js";
import { insertProducts } from "../modules/products/products.service.js";
import { newOrderSchema } from "../modules/purchase-orders/purchase-orders.schema.js";
import { createOrder, moveOrder } from "../modules/purchase-orders/purchase-orders.service.js";
import { newSupplierSchema } from "../modules/suppliers/suppliers.schema.js";
import { insertSuppliers } from "../modules/suppliers/suppliers.service.js";

const lists: Partial<Record<MasterKind, string[]>> = {
  UNIT: ["Bucket", "Bag", "Kilogram", "Litre", "Piece"],
  CATEGORY: ["Waterproofing", "Adhesives", "Chemicals", "Packaging"],
  BRAND: ["Sample Brand"],
  SIZE: ["1L", "5L", "10L", "20L"],
  SHADE: ["White", "Grey"],
  TERRITORY: ["North", "South"],
  PRICE_LIST: ["Wholesale"],
  DEPARTMENT: ["Sales", "Factory"],
  DESIGNATION: ["Sales Officer", "Operator"],
};

/** Made-up records for the temporary database, so its screens have something to show. */
export async function addSampleRecords(companyId: string, userId: string) {
  // Only what adding records looks at.
  const auth = { companyId, userId, permissions: allPermissions } as unknown as AuthContext;
  const day = (daysAgo: number) => addDays(today(), -daysAgo);

  await prisma.masterValue.createMany({
    data: Object.entries(lists).flatMap(([kind, names]) =>
      names.map((name) => ({ companyId, kind: kind as MasterKind, name })),
    ),
  });
  const rows = await prisma.masterValue.findMany({ where: { companyId } });
  const idOf = (kind: MasterKind, name: string) =>
    rows.find((row) => row.kind === kind && row.name === name)!.id;

  const product = (
    [sku, name, type, unit, category, size]: string[],
    [defaultCost, dealerPrice, mrp, minStock]: string[],
  ) =>
    productSchema.parse({
      sku,
      name,
      type,
      unitId: idOf("UNIT", unit!),
      categoryId: idOf("CATEGORY", category!),
      sizeId: size ? idOf("SIZE", size) : null,
      defaultCost,
      dealerPrice,
      mrp,
      minStock,
    });
  const dealer = (input: object) =>
    newDealerSchema.parse({ creditMode: "LIMITED", creditLimit: "100000", creditDays: 30, ...input });

  await prisma.$transaction(async (tx) => {
    await insertProducts(tx, auth, [
      product(["SMP-RC-5L", "Sample Roof Coat", "FINISHED_GOOD", "Bucket", "Waterproofing", "5L"], ["850.50", "1200", "1400", "20"]),
      product(["SMP-RC-20L", "Sample Roof Coat", "FINISHED_GOOD", "Bucket", "Waterproofing", "20L"], ["3150", "4400", "5000", "10"]),
      product(["SMP-TG-20", "Sample Tile Glue", "TRADING_GOOD", "Bag", "Adhesives", ""], ["310", "420.50", "480", "50"]),
      product(["SMP-RESIN", "Sample Resin", "RAW_MATERIAL", "Kilogram", "Chemicals", ""], ["165.25", "0", "0", "500"]),
      product(["SMP-BKT-5L", "Sample Empty Bucket", "PACKAGING", "Piece", "Packaging", "5L"], ["45", "0", "0", "200"]),
    ]);
    await insertDealers(tx, auth, [
      dealer({
        name: "Sample Traders",
        contactPerson: "Sample Person",
        mobile: "01700-000001",
        division: "dhaka",
        district: "gazipur",
        territoryId: idOf("TERRITORY", "North"),
        openingBalance: "10000",
        openingDate: day(40),
      }),
      dealer({
        name: "Example Hardware",
        mobile: "01700-000002",
        division: "khulna",
        district: "jashore",
        territoryId: idOf("TERRITORY", "South"),
        openingBalance: "-2500.75",
        openingDate: day(40),
      }),
      dealer({ name: "Demo Paint House", creditMode: "CASH_ONLY", creditLimit: "0", creditDays: 0 }),
    ]);
    await insertSuppliers(tx, auth, [
      newSupplierSchema.parse({
        name: "Sample Chemicals",
        mobile: "01700-000003",
        paymentDays: 30,
        openingBalance: "45000",
        openingDate: day(40),
      }),
      newSupplierSchema.parse({ name: "Example Packaging", paymentDays: 15 }),
    ]);
    await insertEmployees(tx, companyId, [
      employeeSchema.parse({
        name: "Sample Officer",
        designationId: idOf("DESIGNATION", "Sales Officer"),
        departmentId: idOf("DEPARTMENT", "Sales"),
        mobile: "01700-000004",
        joiningDate: "2025-01-15",
      }),
      employeeSchema.parse({
        name: "Sample Operator",
        designationId: idOf("DESIGNATION", "Operator"),
        departmentId: idOf("DEPARTMENT", "Factory"),
      }),
    ]);
  });
  await addSampleStock(auth, day);
}

/** Opening stock, and an order whose first half has arrived. */
async function addSampleStock(auth: AuthContext, day: (daysAgo: number) => string) {
  const { companyId } = auth;
  const items = await prisma.item.findMany({ where: { companyId } });
  const itemOf = (sku: string) => items.find((item) => item.sku === sku)!;
  const supplier = await prisma.supplier.findFirstOrThrow({
    where: { companyId, name: "Sample Chemicals" },
  });

  const opening = randomUUID();
  const stock: [sku: string, quantity: string, unitCost: string][] = [
    ["SMP-RC-5L", "40", "850.50"],
    ["SMP-TG-20", "120", "310"],
    ["SMP-RESIN", "600", "160"],
    ["SMP-BKT-5L", "150", "45"],
  ];
  await createAdjustment(
    auth,
    {
      id: opening,
      type: "OPENING",
      date: day(30),
      reason: "Sample opening stock",
      lines: stock.map(([sku, quantity, unitCost]) => ({
        itemId: itemOf(sku).id,
        quantity,
        unitCost,
      })),
    },
    {},
  );
  await moveAdjustment(auth, opening, "submit", undefined, {});
  await approveAdjustment(auth, opening, {});

  const [orderId, receiptId] = [randomUUID(), randomUUID()];
  const resin = itemOf("SMP-RESIN");
  const order = newOrderSchema.parse({
    id: orderId,
    supplierId: supplier.id,
    date: day(12),
    expectedDate: day(-5),
    landedCost: "2000",
    lines: [
      {
        itemId: resin.id,
        unitId: resin.unitId,
        quantity: "400",
        unitCost: "165.25",
        taxRate: "15",
      },
    ],
  });
  await createOrder(auth, order, {});
  await moveOrder(auth, orderId, "submit", undefined, {});
  await moveOrder(auth, orderId, "approve", undefined, {});
  const line = await prisma.purchaseOrderLine.findFirstOrThrow({ where: { companyId, orderId } });
  const receipt = newReceiptSchema.parse({
    id: receiptId,
    orderId,
    date: day(6),
    challanNumber: "SAMPLE-77",
    lines: [{ orderLineId: line.id, accepted: "200" }],
  });
  await createReceipt(auth, receipt, {});
  await postReceipt(auth, receiptId, {});
}
