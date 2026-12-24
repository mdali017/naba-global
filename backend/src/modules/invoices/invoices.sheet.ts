import type { Language, SheetColumn } from "../../services/spreadsheet.service.js";
import type { InvoiceState, listInvoices } from "./invoices.service.js";

type Row = Awaited<ReturnType<typeof listInvoices>>["data"][number];

const states: Record<InvoiceState, Record<Language, string>> = {
  open: { en: "Not paid yet", bn: "বাকি আছে" },
  overdue: { en: "Overdue", bn: "মেয়াদ পার" },
  paid: { en: "Paid", bn: "পরিশোধিত" },
};

export const invoiceColumns = (language: Language): SheetColumn<Row>[] => [
  { header: { en: "Number", bn: "নম্বর" }, value: (row) => row.number },
  { header: { en: "Date", bn: "তারিখ" }, value: (row) => row.date },
  { header: { en: "Dealer code", bn: "ডিলার কোড" }, value: (row) => row.dealer.code },
  { header: { en: "Dealer", bn: "ডিলার" }, width: 32, value: (row) => row.dealer.name },
  { header: { en: "Order", bn: "অর্ডার" }, value: (row) => row.order.number },
  { header: { en: "Due on", bn: "পরিশোধের তারিখ" }, value: (row) => row.dueDate },
  { header: { en: "Status", bn: "অবস্থা" }, value: (row) => states[row.state][language] },
  { header: { en: "Total", bn: "মোট" }, format: "money", value: (row) => row.total },
  { header: { en: "Still to pay", bn: "বাকি" }, format: "money", value: (row) => row.open },
];
