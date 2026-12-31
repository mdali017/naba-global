"use client";

import { useTranslations } from "next-intl";
import { type Column, DataTable } from "@/components/shared/data-table";
import { DocumentStatusBadge } from "@/components/shared/document-status-badge";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListPanel } from "@/components/shared/list-panel";
import { RowActions } from "@/components/shared/row-actions";
import { PageHeader } from "@/components/shared/page-header";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { DealerFilter } from "@/features/dealers/dealer-select";
import { useSalesSettings } from "@/features/pricing/api";
import { PricingTabs } from "@/features/pricing/pricing-tabs";
import { SwitchedOff } from "@/features/pricing/switched-off";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Commission, commissionsApi, commissionStatuses, useWorkOut } from "./api";

const filterNames = ["search", "status", "dealerId"];

export function CommissionsPage() {
  const t = useTranslations("Commissions");
  const pricingT = useTranslations("Pricing");
  const documentT = useTranslations("Documents");
  const salesT = useTranslations("Sales");
  const statusT = useTranslations("DocumentStatus");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const navT = useTranslations("Nav");
  const usersT = useTranslations("Users");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const { permissions } = useSession();
  const [params, change] = useListParams();
  const commissions = commissionsApi.useList(params);
  const offset = commissions.data ? (commissions.data.page - 1) * commissions.data.pageSize : 0;
  const { data: settings } = useSalesSettings();
  const workOut = useWorkOut();
  const mayWorkOut = permissions.includes("pricingRules.create") && settings?.commissionEnabled;

  const columns: Column<Commission>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "number",
      header: documentT("number"),
      cell: (row) => <TwoLines first={row.number} second={row.dealer.name} />,
    },
    { key: "rule", header: t("rule"), cell: (row) => row.rule.name },
    {
      key: "for",
      header: t("for"),
      cell: (row) =>
        row.sourceLabel ??
        pricingT("fromTo", { from: format.date(row.periodFrom), to: format.date(row.periodTo) }),
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <DocumentStatusBadge status={row.status} />,
    },
    {
      key: "amount",
      header: pricingT("commission"),
      align: "end",
      cell: (row) => format.money(row.amount),
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => (
        <RowActions name={row.number} viewHref={`/pricing-rules/commissions/${row.id}`} />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("pricingRules")}
        actions={
          mayWorkOut && (
            <Button disabled={workOut.isPending} onClick={() => workOut.mutate()}>
              {t(workOut.isPending ? "workingOut" : "workOut")}
            </Button>
          )
        }
      />
      <PricingTabs />
      {settings && !settings.commissionEnabled && <SwitchedOff text={pricingT("commissionsOff")} />}
      <p className="mb-4 max-w-2xl text-sm text-muted">{t("hint")}</p>
      {workOut.isError && (
        <div className="mb-4">
          <Alert>{errorText(workOut.error)}</Alert>
        </div>
      )}
      {workOut.data && (
        <p role="status" className="mb-4 rounded-xl border border-border bg-success-soft p-4 text-sm text-success">
          {workOut.data.count > 0
            ? t("workedOut", {
                count: format.number(workOut.data.count),
                amount: format.money(workOut.data.amount),
              })
            : t("nothingNew")}
        </p>
      )}
      <ListPanel
        label={pricingT("commissionsTab")}
        query={commissions}
        onPage={(page) => change({ page: String(page) })}
        filtered={filterNames.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filterNames.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={salesT("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <SelectField
              label={usersT("status")}
              value={params.get("status") ?? ""}
              onChange={(event) => change({ status: event.target.value })}
              options={[
                { value: "", label: listT("all") },
                ...commissionStatuses.map((status) => ({ value: status, label: statusT(status) })),
              ]}
            />
            <DealerFilter
              value={params.get("dealerId") ?? ""}
              onChange={(dealerId) => change({ dealerId })}
            />
            <SelectField
              label={listT("sortBy")}
              value={params.get("order") ?? "desc"}
              onChange={(event) => change({ order: event.target.value })}
              options={[
                { value: "desc", label: usersT("sort.createdAt:desc") },
                { value: "asc", label: usersT("sort.createdAt:asc") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={pricingT("commissionsTab")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}
