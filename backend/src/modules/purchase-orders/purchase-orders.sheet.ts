import type { OrderStatus } from "../../generated/prisma/enums.js";
import type { Language, SheetColumn } from "../../services/spreadsheet.service.js";
import type { listOrders } from "./purchase-orders.service.js";

type Row = Awaited<ReturnType<typeof listOrders>>["data"][number];

const statuses: Record<OrderStatus, Record<Language, string>> = {
  DRAFT: { en: "Draft", bn: "খসড়া" },
  PENDING: { en: "Waiting for approval", bn: "অনুমোদনের অপেক্ষায়" },
  APPROVED: { en: "Approved", bn: "অনুমোদিত" },
  PARTLY_RECEIVED: { en: "Partly received", bn: "আংশিক এসেছে" },
  RECEIVED: { en: "Received", bn: "সব এসেছে" },
  CLOSED: { en: "Closed", bn: "বন্ধ" },
  CANCELLED: { en: "Cancelled", bn: "বাতিল" },
};

export const orderColumns = (language: Language, withCost: boolean): SheetColumn<Row>[] => [
  { header: { en: "Number", bn: "নম্বর" }, value: (row) => row.number },
  { header: { en: "Supplier", bn: "সরবরাহকারী" }, width: 32, value: (row) => row.supplier.name },
  {
    header: { en: "Products", bn: "পণ্য" },
    width: 40,
    value: (row) =>
      row.lines
        .map((line) => `${line.item.name} (${line.quantity.replace(/\.?0+$/, "")} ${line.unit.name})`)
        .join(", "),
  },
  { header: { en: "Date", bn: "তারিখ" }, value: (row) => row.date },
  { header: { en: "Expected on", bn: "কবে আসবে" }, value: (row) => row.expectedDate },
  { header: { en: "Status", bn: "অবস্থা" }, value: (row) => statuses[row.status][language] },
  ...(withCost
    ? [
        {
          header: { en: "Total", bn: "মোট" },
          format: "money" as const,
          value: (row: Row) => row.total,
        },
        {
          header: { en: "Paid", bn: "জমা" },
          format: "money" as const,
          value: (row: Row) => row.paidAmount,
        },
        {
          header: { en: "Due", bn: "বাকি" },
          format: "money" as const,
          value: (row: Row) => row.dueAmount,
        },
      ]
    : []),
];
