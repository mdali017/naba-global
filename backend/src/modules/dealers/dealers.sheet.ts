import { divisionList, findDivision } from "../../config/districts.js";
import { findCodes } from "../../services/code.service.js";
import type { ImportDefinition } from "../../services/import.service.js";
import { assertMayPost } from "../../services/ledger.service.js";
import type { Language, SheetColumn } from "../../services/spreadsheet.service.js";
import { type NewDealerInput, newDealerSchema } from "./dealers.schema.js";
import { insertDealers, type listDealers } from "./dealers.service.js";

type Row = Awaited<ReturnType<typeof listDealers>>["data"][number];

const creditModes = {
  LIMITED: { en: "Credit limit", bn: "ক্রেডিট লিমিট" },
  CASH_ONLY: { en: "Cash only", bn: "শুধু নগদ" },
  UNLIMITED: { en: "Unlimited", bn: "সীমাহীন" },
};

const headers = {
  code: { en: "Code", bn: "কোড" },
  name: { en: "Business name", bn: "প্রতিষ্ঠানের নাম" },
  contactPerson: { en: "Contact person", bn: "যোগাযোগের ব্যক্তি" },
  mobile: { en: "Mobile", bn: "মোবাইল" },
  email: { en: "Email", bn: "ইমেইল" },
  billingAddress: { en: "Billing address", bn: "বিলের ঠিকানা" },
  deliveryAddress: { en: "Delivery address", bn: "ডেলিভারির ঠিকানা" },
  division: { en: "Division", bn: "বিভাগ" },
  district: { en: "District", bn: "জেলা" },
  area: { en: "Area", bn: "স্থান" },
  territory: { en: "Territory", bn: "এলাকা" },
  bin: { en: "BIN", bn: "বিআইএন" },
  tin: { en: "TIN", bn: "টিআইএন" },
  priceList: { en: "Price list", bn: "মূল্য তালিকা" },
  creditMode: { en: "Credit", bn: "ক্রেডিট" },
  creditLimit: { en: "Credit limit amount", bn: "ক্রেডিট লিমিটের টাকা" },
  creditDays: { en: "Credit days", bn: "ক্রেডিটের দিন" },
  openingBalance: { en: "Opening balance", bn: "শুরুর বকেয়া" },
  openingDate: { en: "Opening date", bn: "শুরুর তারিখ" },
};

const placeName = (language: Language, division: string | null, district?: string | null) => {
  const found = findDivision(division);
  const place = district === undefined ? found : found?.districts.find(({ code }) => code === district);
  return place?.[language];
};

export const dealerColumns = (language: Language): SheetColumn<Row>[] => [
  { header: headers.code, value: (row) => row.code },
  { header: headers.name, width: 32, value: (row) => row.name },
  { header: headers.contactPerson, value: (row) => row.contactPerson },
  { header: headers.mobile, value: (row) => row.mobile },
  { header: headers.division, value: (row) => placeName(language, row.division) },
  { header: headers.district, value: (row) => placeName(language, row.division, row.district) },
  { header: headers.territory, value: (row) => row.territory?.name },
  { header: { en: "Sales executive", bn: "সেলস এক্সিকিউটিভ" }, value: (row) => row.salesExecutive?.name },
  { header: headers.creditMode, value: (row) => creditModes[row.creditMode][language] },
  { header: headers.creditLimit, format: "money", value: (row) => row.creditLimit },
  { header: { en: "Balance", bn: "বকেয়া" }, format: "money", value: (row) => row.balance },
];

const same = (text: string | undefined, ...names: string[]) =>
  names.some((name) => name.toLowerCase() === (text ?? "").toLowerCase());

/** Unknown names stay as they are, so the form's own check reports them. */
function readPlace(divisionText = "", districtText = "") {
  const division = divisionList.find(({ code, en, bn }) => same(divisionText, code, en, bn));
  const districts = division ? division.districts : divisionList.flatMap((item) => item.districts);
  const district = districts.find(({ code, en, bn }) => same(districtText, code, en, bn));
  // The district alone is enough to know the division.
  const owner = division ?? divisionList.find((item) => district && item.districts.includes(district));
  return {
    division: divisionText && !division ? divisionText : (owner?.code ?? null),
    district: districtText ? (district?.code ?? districtText) : null,
  };
}

export const dealerImport: ImportDefinition<NewDealerInput> = {
  name: "dealers",
  action: "dealer.import",
  permission: "dealers.create",
  columns: [
    { key: "code", header: headers.code, required: true, example: "D-0101" },
    { key: "name", header: headers.name, required: true, example: "Example Traders" },
    { key: "contactPerson", header: headers.contactPerson, example: "Example Person" },
    { key: "mobile", header: headers.mobile, example: "01700000000" },
    { key: "email", header: headers.email, example: "dealer@example.com" },
    { key: "billingAddress", header: headers.billingAddress, example: "12 Example Road" },
    { key: "deliveryAddress", header: headers.deliveryAddress, example: "" },
    { key: "division", header: headers.division, example: "Dhaka" },
    { key: "district", header: headers.district, example: "Gazipur" },
    { key: "area", header: headers.area, example: "Tongi" },
    { key: "territory", header: headers.territory, example: "North" },
    { key: "bin", header: headers.bin, example: "" },
    { key: "tin", header: headers.tin, example: "" },
    { key: "priceList", header: headers.priceList, example: "" },
    { key: "creditMode", header: headers.creditMode, example: "Credit limit" },
    { key: "creditLimit", header: headers.creditLimit, example: "100000" },
    { key: "creditDays", header: headers.creditDays, example: "30" },
    { key: "openingBalance", header: headers.openingBalance, example: "10000" },
    { key: "openingDate", header: headers.openingDate, example: "2026-12-31" },
  ],
  keyColumn: "code",
  masters: { territory: "TERRITORY", priceList: "PRICE_LIST" },
  toInput: (values, ids) => ({
    ...values,
    ...readPlace(values.division, values.district),
    territoryId: ids.territory,
    priceListId: ids.priceList,
    creditMode: values.creditMode
      ? Object.entries(creditModes).find(([key, { en, bn }]) => same(values.creditMode, key, en, bn))?.[0]
      : "LIMITED",
    creditLimit: values.creditLimit || "0",
    creditDays: Number(values.creditDays || "0"),
    openingBalance: values.openingBalance || "0",
    openingDate: values.openingDate || undefined,
  }),
  schema: newDealerSchema,
  findExisting: (db, companyId, keys) => findCodes(db, companyId, "dealer", keys),
  create: async (db, auth, inputs) => {
    for (const input of inputs) assertMayPost(auth, input.openingBalance);
    await insertDealers(db, auth, inputs);
  },
};
