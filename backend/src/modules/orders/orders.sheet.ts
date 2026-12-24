import type { SalesOrderStatus } from "../../generated/prisma/enums.js";
import type { Language, SheetColumn } from "../../services/spreadsheet.service.js";
import type { listOrders } from "./orders.service.js";

type Row = Awaited<ReturnType<typeof listOrders>>["data"][number];

const statuses: Record<SalesOrderStatus, Record<Language, string>> = {
  DRAFT: { en: "Draft", bn: "খসড়া" },
  PENDING: { en: "Waiting for approval", bn: "অনুমোদনের অপেক্ষায়" },
  APPROVED: { en: "Approved", bn: "অনুমোদিত" },
  PARTLY_DELIVERED: { en: "Partly delivered", bn: "আংশিক ডেলিভারি" },
  DELIVERED: { en: "Delivered", bn: "ডেলিভারি হয়েছে" },
  CLOSED: { en: "Closed", bn: "বন্ধ" },
  CANCELLED: { en: "Cancelled", bn: "বাতিল" },
};

export const orderColumns = (language: Language): SheetColumn<Row>[] => [
  { header: { en: "Number", bn: "নম্বর" }, value: (row) => row.number },
  { header: { en: "Date", bn: "তারিখ" }, value: (row) => row.date },
  { header: { en: "Dealer code", bn: "ডিলার কোড" }, value: (row) => row.dealer.code },
  { header: { en: "Dealer", bn: "ডিলার" }, width: 32, value: (row) => row.dealer.name },
  {
    header: { en: "Sales executive", bn: "সেলস এক্সিকিউটিভ" },
    width: 24,
    value: (row) => row.salesExecutive?.name,
  },
  { header: { en: "Deliver on", bn: "কবে ডেলিভারি" }, value: (row) => row.deliveryDate },
  { header: { en: "Status", bn: "অবস্থা" }, width: 24, value: (row) => statuses[row.status][language] },
  { header: { en: "Total", bn: "মোট" }, format: "money", value: (row) => row.total },
];
