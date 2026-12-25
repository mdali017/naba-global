import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { api, apiPage, type Page } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";

type Choice = { value: string; label: string };
export type ReportGroup = {
  key: string;
  title: string;
  reports: { key: string; title: string }[];
};

/** What the page of a report shows above the rows. All texts come in the language of the reader. */
export type ReportSetup = {
  key: string;
  title: string;
  note: string | null;
  period: "range" | "now";
  by: Choice[];
  filters: { name: string; label: string; required: boolean; options: Choice[] }[];
  mayExport: boolean;
};

export type ReportColumn = {
  key: string;
  header: string;
  kind: "text" | "date" | "month" | "time" | "count" | "money" | "quantity" | "cost" | "percent";
  link: boolean;
  nowrap: boolean;
};
export type ReportRow = {
  /** Its place in the report: a row has no id of its own. */
  position: number;
  values: Record<string, string | null>;
  link?: { type: string; id: string };
  strong?: boolean;
};
export type ReportPage = Page<ReportRow> & {
  columns: ReportColumn[];
  totals: Record<string, AmountText>;
  /** Empty for statements with a fixed order. */
  sort: { key: string; order: "asc" | "desc" } | null;
  searchable: boolean;
};

export function useReports() {
  const language = useLocale();
  return useQuery({
    queryKey: ["reports", language],
    queryFn: () => api<ReportGroup[]>(`/reports?language=${language}`),
  });
}

export function useReportSetup(key: string) {
  const language = useLocale();
  return useQuery({
    queryKey: ["reports", key, "setup", language],
    queryFn: () => api<ReportSetup>(`/reports/${key}/setup?language=${language}`),
  });
}

export function useReport(key: string, query: string) {
  const language = useLocale();
  return useQuery({
    queryKey: ["reports", key, "rows", language, query],
    queryFn: async () => {
      const page = (await apiPage<Omit<ReportRow, "position">>(
        `/reports/${key}?${query}&language=${language}`,
      )) as unknown as ReportPage;
      const rows = page.rows.map((row, position) => ({ ...row, position }));
      return { ...page, rows };
    },
    placeholderData: keepPreviousData,
  });
}
