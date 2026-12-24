import { findCodes } from "../../services/code.service.js";
import type { ImportDefinition } from "../../services/import.service.js";
import { assertMayPost } from "../../services/ledger.service.js";
import type { SheetColumn } from "../../services/spreadsheet.service.js";
import { type NewSupplierInput, newSupplierSchema } from "./suppliers.schema.js";
import { insertSuppliers, type listSuppliers } from "./suppliers.service.js";

type Row = Awaited<ReturnType<typeof listSuppliers>>["data"][number];

const headers = {
  code: { en: "Code", bn: "কোড" },
  name: { en: "Name", bn: "নাম" },
  contactPerson: { en: "Contact person", bn: "যোগাযোগের ব্যক্তি" },
  mobile: { en: "Mobile", bn: "মোবাইল" },
  email: { en: "Email", bn: "ইমেইল" },
  address: { en: "Address", bn: "ঠিকানা" },
  bin: { en: "BIN", bn: "বিআইএন" },
  paymentDays: { en: "Payment days", bn: "পরিশোধের দিন" },
  bankDetails: { en: "Bank details", bn: "ব্যাংকের তথ্য" },
  openingBalance: { en: "Opening balance", bn: "শুরুর দেনা" },
  openingDate: { en: "Opening date", bn: "শুরুর তারিখ" },
};

export const supplierColumns: SheetColumn<Row>[] = [
  { header: headers.code, value: (row) => row.code },
  { header: headers.name, width: 32, value: (row) => row.name },
  { header: headers.contactPerson, value: (row) => row.contactPerson },
  { header: headers.mobile, value: (row) => row.mobile },
  { header: headers.email, width: 26, value: (row) => row.email },
  { header: headers.address, width: 32, value: (row) => row.address },
  { header: headers.bin, value: (row) => row.bin },
  { header: headers.paymentDays, format: "quantity", value: (row) => String(row.paymentDays) },
  { header: { en: "Payable", bn: "দেনা" }, format: "money", value: (row) => row.balance },
];

export const supplierImport: ImportDefinition<NewSupplierInput> = {
  name: "suppliers",
  action: "supplier.import",
  permission: "suppliers.create",
  columns: [
    { key: "code", header: headers.code, required: true, example: "S-0101" },
    { key: "name", header: headers.name, required: true, example: "Example Chemicals" },
    { key: "contactPerson", header: headers.contactPerson, example: "Example Person" },
    { key: "mobile", header: headers.mobile, example: "01700000000" },
    { key: "email", header: headers.email, example: "supplier@example.com" },
    { key: "address", header: headers.address, example: "12 Example Road" },
    { key: "bin", header: headers.bin, example: "" },
    { key: "paymentDays", header: headers.paymentDays, example: "30" },
    { key: "bankDetails", header: headers.bankDetails, example: "" },
    { key: "openingBalance", header: headers.openingBalance, example: "5000" },
    { key: "openingDate", header: headers.openingDate, example: "2026-12-31" },
  ],
  keyColumn: "code",
  masters: {},
  toInput: (values) => ({
    ...values,
    paymentDays: Number(values.paymentDays || "0"),
    openingBalance: values.openingBalance || "0",
    openingDate: values.openingDate || undefined,
  }),
  schema: newSupplierSchema,
  findExisting: (db, companyId, keys) => findCodes(db, companyId, "supplier", keys),
  create: async (db, auth, inputs) => {
    for (const input of inputs) assertMayPost(auth, input.openingBalance);
    await insertSuppliers(db, auth, inputs);
  },
};
