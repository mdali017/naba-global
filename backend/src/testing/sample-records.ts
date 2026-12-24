import { allPermissions } from "../config/permissions.js";
import type { MasterKind } from "../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import type { AuthContext } from "../modules/auth/auth.repository.js";
import { newDealerSchema } from "../modules/dealers/dealers.schema.js";
import { insertDealers } from "../modules/dealers/dealers.service.js";
import { employeeSchema } from "../modules/employees/employees.schema.js";
import { insertEmployees } from "../modules/employees/employees.service.js";
import { productSchema } from "../modules/products/products.schema.js";
import { insertProducts } from "../modules/products/products.service.js";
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
        openingDate: "2026-12-01",
      }),
      dealer({
        name: "Example Hardware",
        mobile: "01700-000002",
        division: "khulna",
        district: "jashore",
        territoryId: idOf("TERRITORY", "South"),
        openingBalance: "-2500.75",
        openingDate: "2026-12-01",
      }),
      dealer({ name: "Demo Paint House", creditMode: "CASH_ONLY", creditLimit: "0", creditDays: 0 }),
    ]);
    await insertSuppliers(tx, auth, [
      newSupplierSchema.parse({
        name: "Sample Chemicals",
        mobile: "01700-000003",
        paymentDays: 30,
        openingBalance: "45000",
        openingDate: "2026-12-01",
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
}
