import { prisma } from "../../lib/prisma.js";
import type { Language } from "../../services/spreadsheet.service.js";
import { listActors } from "../audit-log/audit-log.service.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { dealerScope, findExecutives } from "../dealers/dealers.repository.js";
import { methodNames } from "../dealer-payments/dealer-payments.sheet.js";
import { typeNames } from "../products/item-names.js";
import { visibleTypes } from "../products/products.service.js";
import { dueLabels, text } from "./parts.js";
import type { Text } from "./report.types.js";
import type { FilterName } from "./reports.schema.js";

export type Option = { value: string; label: string };
type Filter = {
  label: Text;
  /** Always has a value: a book is of one account. */
  required?: boolean;
  options: (auth: AuthContext, language: Language) => Promise<Option[]> | Option[];
};

const toOptions = (rows: { id: string; name: string; code?: string }[]): Option[] =>
  rows.map(({ id, name, code }) => ({ value: id, label: code ? `${name} (${code})` : name }));
const fromLabels = (labels: Record<string, Text>, language: Language): Option[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label: label[language] }));

const named = { id: true, code: true, name: true } as const;
const byName = [{ name: "asc" }, { code: "asc" }] as const;

/** Every filter a report can have, with what can be chosen. Only what the user may see. */
export const filters: Record<FilterName, Filter> = {
  dealerId: {
    label: text("Dealer", "ডিলার"),
    options: async (auth) =>
      toOptions(
        await prisma.dealer.findMany({
          where: dealerScope(auth),
          select: named,
          orderBy: [...byName],
        }),
      ),
  },
  salesExecutiveId: {
    label: text("Sales executive", "সেলস এক্সিকিউটিভ"),
    options: async ({ companyId }) => toOptions(await findExecutives(companyId)),
  },
  territoryId: {
    label: text("Territory", "এলাকা"),
    options: async ({ companyId }) =>
      toOptions(
        await prisma.masterValue.findMany({
          where: { companyId, kind: "TERRITORY" },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        }),
      ),
  },
  itemId: {
    label: text("Product", "পণ্য"),
    options: async (auth) => {
      const rows = await prisma.item.findMany({
        where: { companyId: auth.companyId, type: { in: visibleTypes(auth) } },
        select: { id: true, sku: true, name: true },
        orderBy: [{ name: "asc" }, { sku: "asc" }],
      });
      return toOptions(rows.map(({ sku, ...row }) => ({ ...row, code: sku })));
    },
  },
  supplierId: {
    label: text("Supplier", "সরবরাহকারী"),
    options: async ({ companyId }) =>
      toOptions(
        await prisma.supplier.findMany({
          where: { companyId },
          select: named,
          orderBy: [...byName],
        }),
      ),
  },
  accountId: {
    label: text("Cash or bank", "ক্যাশ বা ব্যাংক"),
    required: true,
    options: async ({ companyId }) =>
      toOptions(
        await prisma.account.findMany({
          where: { companyId, moneyKind: { not: null } },
          select: { id: true, name: true },
          orderBy: { code: "asc" },
        }),
      ),
  },
  employeeId: {
    label: text("Employee", "কর্মচারী"),
    options: async ({ companyId }) =>
      toOptions(
        await prisma.employee.findMany({
          where: { companyId },
          select: named,
          orderBy: [...byName],
        }),
      ),
  },
  actorId: {
    label: text("Person", "কে"),
    options: async ({ companyId }) => toOptions(await listActors(companyId)),
  },
  itemType: {
    label: text("Type", "ধরন"),
    options: (auth, language) => {
      const types: string[] = visibleTypes(auth);
      return fromLabels(typeNames, language).filter(({ value }) => types.includes(value));
    },
  },
  method: {
    label: text("Method", "মাধ্যম"),
    options: (_auth, language) => fromLabels(methodNames, language),
  },
  due: {
    label: text("Status", "অবস্থা"),
    options: (_auth, language) => fromLabels(dueLabels, language),
  },
  orderStatus: {
    label: text("Order status", "অর্ডারের অবস্থা"),
    options: (_auth, language) =>
      fromLabels(
        {
          PROCESSING: text("Processing", "চলমান"),
          COMPLETE: text("Complete", "সম্পন্ন"),
          CANCELLED: text("Cancelled", "বাতিল"),
        },
        language,
      ),
  },
  activity: {
    label: text("Which actions", "কোন কাজ"),
    options: (_auth, language) =>
      fromLabels({ decisions: text("Approvals and postings", "অনুমোদন ও পোস্টিং") }, language),
  },
};
