import type { SalesOrderStatus } from "../../generated/prisma/enums.js";
import type { Language, SheetColumn } from "../../services/spreadsheet.service.js";
import type { OrderDisplayStatus } from "./orders.schema.js";
import type { listOrders } from "./orders.service.js";

type Row = Awaited<ReturnType<typeof listOrders>>["data"][number];

export const orderDisplayStatusNames: Record<OrderDisplayStatus, Record<Language, string>> = {
  PROCESSING: { en: "Processing", bn: "প্রসেসিং" },
  COMPLETE: { en: "Complete", bn: "সম্পন্ন" },
  CANCELLED: { en: "Cancel", bn: "বাতিল" },
};

export const orderStatusNames: Record<SalesOrderStatus, Record<Language, string>> = {
  DRAFT: { en: "Processing", bn: "প্রসেসিং" },
  PENDING: { en: "Waiting for approval", bn: "অনুমোদনের অপেক্ষায়" },
  APPROVED: { en: "Approved", bn: "অনুমোদিত" },
  PARTLY_DELIVERED: { en: "Partly delivered", bn: "আংশিক ডেলিভারি" },
  DELIVERED: { en: "Delivered", bn: "ডেলিভারি হয়েছে" },
  CLOSED: { en: "Closed", bn: "বন্ধ" },
  CANCELLED: { en: "Cancel", bn: "বাতিল" },
};

export const orderColumns = (language: Language): SheetColumn<Row>[] => [
  { header: { en: "Number", bn: "নম্বর" }, value: (row) => row.number },
  { header: { en: "Date", bn: "তারিখ" }, value: (row) => row.date },
  { header: { en: "Dealer code", bn: "ডিলার কোড" }, value: (row) => row.dealer.code },
  { header: { en: "Dealer", bn: "ডিলার" }, width: 32, value: (row) => row.dealer.name },
  {
    header: { en: "Products", bn: "পণ্য" },
    width: 40,
    value: (row) =>
      row.lines
        .map((line) => `${line.item.name} (${line.quantity.replace(/\.?0+$/, "")} ${line.unit.name})`)
        .join(", "),
  },
  {
    header: { en: "Sales executive", bn: "সেলস এক্সিকিউটিভ" },
    width: 24,
    value: (row) => row.salesExecutive?.name,
  },
  { header: { en: "Deliver on", bn: "কবে ডেলিভারি" }, value: (row) => row.deliveryDate },
  {
    header: { en: "Status", bn: "অবস্থা" },
    width: 24,
    value: (row) => orderDisplayStatusNames[row.displayStatus][language],
  },
  { header: { en: "Total", bn: "মোট" }, format: "money", value: (row) => row.total },
  { header: { en: "Paid", bn: "জমা" }, format: "money", value: (row) => row.paidAmount },
  { header: { en: "Due", bn: "বাকি" }, format: "money", value: (row) => row.dueAmount },
];
