import type { CollectionStatus, PaymentMethod } from "../../generated/prisma/enums.js";
import type { Language, SheetColumn } from "../../services/spreadsheet.service.js";
import type { listPayments } from "./dealer-payments.service.js";

type Row = Awaited<ReturnType<typeof listPayments>>["data"][number];

export const methodNames: Record<PaymentMethod, Record<Language, string>> = {
  CASH: { en: "Cash", bn: "নগদ" },
  BANK: { en: "Bank transfer", bn: "ব্যাংক ট্রান্সফার" },
  CHEQUE: { en: "Cheque", bn: "চেক" },
  MOBILE: { en: "Mobile banking", bn: "মোবাইল ব্যাংকিং" },
};

const statuses: Record<CollectionStatus, Record<Language, string>> = {
  CLAIMED: { en: "To be checked", bn: "যাচাই বাকি" },
  PENDING_CLEARANCE: { en: "Cheque not cleared yet", bn: "চেক ক্লিয়ার হয়নি" },
  POSTED: { en: "Received", bn: "জমা হয়েছে" },
  BOUNCED: { en: "Cheque bounced", bn: "চেক বাউন্স" },
  REVERSED: { en: "Reversed", bn: "রিভার্স" },
  REJECTED: { en: "Rejected", bn: "নাকচ" },
};

export const paymentColumns = (language: Language): SheetColumn<Row>[] => [
  { header: { en: "Number", bn: "নম্বর" }, value: (row) => row.number },
  { header: { en: "Date", bn: "তারিখ" }, value: (row) => row.date },
  { header: { en: "Dealer code", bn: "ডিলার কোড" }, value: (row) => row.dealer.code },
  { header: { en: "Dealer", bn: "ডিলার" }, width: 32, value: (row) => row.dealer.name },
  { header: { en: "Method", bn: "মাধ্যম" }, value: (row) => methodNames[row.method][language] },
  { header: { en: "Reference", bn: "রেফারেন্স" }, value: (row) => row.reference },
  { header: { en: "Received in", bn: "কোথায় জমা" }, width: 24, value: (row) => row.account.name },
  {
    header: { en: "Collected by", bn: "কে আদায় করেছেন" },
    width: 24,
    value: (row) => row.collector?.name,
  },
  { header: { en: "Status", bn: "অবস্থা" }, width: 24, value: (row) => statuses[row.status][language] },
  { header: { en: "Amount", bn: "টাকা" }, format: "money", value: (row) => row.amount },
];
