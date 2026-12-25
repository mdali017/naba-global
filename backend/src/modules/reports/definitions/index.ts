import type { Report, ReportGroup, Text } from "../report.types.js";
import { dealerReports } from "./dealers.js";
import { factoryReports } from "./factory.js";
import { financeReports } from "./finance.js";
import { peopleReports } from "./people.js";
import { purchaseReports } from "./purchase.js";
import { salesReports } from "./sales.js";

export const reports: Report[] = [
  ...salesReports,
  ...dealerReports,
  ...purchaseReports,
  ...factoryReports,
  ...financeReports,
  ...peopleReports,
];

export const groupNames: Record<ReportGroup, Text> = {
  sales: { en: "Sales", bn: "বিক্রয়" },
  dealers: { en: "Dealers and collection", bn: "ডিলার ও আদায়" },
  purchase: { en: "Purchase", bn: "ক্রয়" },
  factory: { en: "Stock and factory", bn: "মজুদ ও কারখানা" },
  finance: { en: "Accounts", bn: "হিসাব" },
  people: { en: "People and activity", bn: "জনবল ও কার্যকলাপ" },
};
