import type { SheetColumn } from "../../services/spreadsheet.service.js";
import type { listReceivables } from "./receivables.service.js";

type Row = Awaited<ReturnType<typeof listReceivables>>["data"][number];

export const receivableColumns: SheetColumn<Row>[] = [
  { header: { en: "Dealer code", bn: "ডিলার কোড" }, value: (row) => row.code },
  { header: { en: "Dealer", bn: "ডিলার" }, width: 32, value: (row) => row.name },
  { header: { en: "Mobile", bn: "মোবাইল" }, value: (row) => row.mobile },
  {
    header: { en: "Sales executive", bn: "সেলস এক্সিকিউটিভ" },
    width: 24,
    value: (row) => row.salesExecutive?.name,
  },
  { header: { en: "Due", bn: "বকেয়া" }, format: "money", value: (row) => row.due },
  { header: { en: "Not due yet", bn: "মেয়াদ আছে" }, format: "money", value: (row) => row.current },
  { header: { en: "1–30 days late", bn: "১–৩০ দিন পার" }, format: "money", value: (row) => row.days30 },
  { header: { en: "31–60 days late", bn: "৩১–৬০ দিন পার" }, format: "money", value: (row) => row.days60 },
  { header: { en: "61–90 days late", bn: "৬১–৯০ দিন পার" }, format: "money", value: (row) => row.days90 },
  {
    header: { en: "Over 90 days late", bn: "৯০ দিনের বেশি পার" },
    format: "money",
    value: (row) => row.older,
  },
  { header: { en: "Advance", bn: "অগ্রিম" }, format: "money", value: (row) => row.advance },
  {
    header: { en: "Cheques waiting", bn: "অপেক্ষমাণ চেক" },
    format: "money",
    value: (row) => row.pendingCheques,
  },
];
