"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { DocumentList } from "@/components/shared/document-list";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { ButtonLink } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { useSession } from "@/lib/session-context";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { AccountsTabs } from "./accounts-tabs";
import { entriesApi, type Entry, entryTypes, useAccountName } from "./api";

export function EntriesPage() {
  const t = useTranslations("Accounts");
  const typeT = useTranslations("EntryTypes");
  const documentT = useTranslations("Documents");
  const listT = useTranslations("List");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const format = useFormatters();
  const accountName = useAccountName();
  const { permissions } = useSession();
  const list = useListParams();
  const [params, change] = list;
  const sides = ({ lines }: Entry) =>
    lines.length === 2 ? lines.map((line) => accountName(line.account)).join(" ← ") : null;

  return (
    <>
      <PageHeader
        title={navT("accounts")}
        actions={
          permissions.includes("accounts.create") && (
            <ButtonLink href="/accounts/new" className="w-full sm:w-auto">
              <Plus aria-hidden className="size-4" />
              {t("add")}
            </ButtonLink>
          )
        }
      />
      <AccountsTabs />
      <DocumentList
        label={t("entriesTab")}
        searchHint={t("searchHint")}
        query={entriesApi.useList(params)}
        list={list}
        statuses={["PENDING", "POSTED", "REVERSED", "CANCELLED"]}
        columns={[
          {
            key: "number",
            header: documentT("number"),
            cell: (row) => <TwoLines first={row.number} second={typeT(row.type)} />,
          },
          {
            key: "date",
            header: documentT("date"),
            nowrap: true,
            cell: (row) => format.date(row.date),
          },
          {
            key: "title",
            header: t("what"),
            cell: (row) => <TwoLines first={row.title} second={sides(row)} />,
          },
          {
            key: "status",
            header: usersT("status"),
            cell: (row) => <DocumentStatusBadge status={row.status} />,
          },
          {
            key: "amount",
            header: t("amount"),
            align: "end",
            cell: (row) => format.money(row.amount),
          },
        ]}
        hrefOf={(row) => `/accounts/${row.id}`}
        editHrefOf={(row) =>
          row.status === "PENDING" && permissions.includes("accounts.create")
            ? `/accounts/${row.id}/edit`
            : null
        }
        filterNames={["type"]}
        filters={
          <SelectField
            label={t("type")}
            value={params.get("type") ?? ""}
            onChange={(event) => change({ type: event.target.value })}
            options={[
              { value: "", label: listT("all") },
              ...entryTypes.map((type) => ({ value: type, label: typeT(type) })),
            ]}
          />
        }
      />
    </>
  );
}
