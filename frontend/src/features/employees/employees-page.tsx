"use client";

import { useTranslations } from "next-intl";
import { ActiveBadge } from "@/components/shared/active-badge";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { ListActions } from "@/components/shared/list-actions";
import { ListPanel } from "@/components/shared/list-panel";
import { OpenLink } from "@/components/shared/open-link";
import { PageHeader } from "@/components/shared/page-header";
import { StatusSortFilters } from "@/components/shared/status-sort-filters";
import { TwoLines } from "@/components/shared/two-lines";
import { MasterFilter } from "@/features/masters/master-select";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Employee, employeesApi } from "./api";

const filters = ["search", "status", "departmentId", "designationId"];

export function EmployeesPage() {
  const t = useTranslations("Employees");
  const dealersT = useTranslations("Dealers");
  const navT = useTranslations("Nav");
  const listT = useTranslations("List");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const [params, change] = useListParams();
  const employees = employeesApi.useList(params);
  const offset = employees.data ? (employees.data.page - 1) * employees.data.pageSize : 0;
  const exportPath = employeesApi.useExportPath(params);

  const columns: Column<Employee>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "name",
      header: usersT("name"),
      cell: (row) => <TwoLines first={row.name} second={row.code} />,
    },
    {
      key: "designation",
      header: t("designation"),
      cell: (row) => (
        <TwoLines first={row.designation?.name ?? "–"} second={row.department?.name} />
      ),
    },
    { key: "mobile", header: dealersT("mobile"), cell: (row) => row.mobile ?? "–" },
    {
      key: "joined",
      header: t("joiningDate"),
      nowrap: true,
      cell: (row) => (row.joiningDate ? format.date(row.joiningDate) : "–"),
    },
    {
      key: "status",
      header: usersT("status"),
      cell: (row) => <ActiveBadge active={row.isActive} />,
    },
    {
      key: "actions",
      header: usersT("actions"),
      align: "end",
      cell: (row) => <OpenLink href={`/employees/${row.id}`} name={row.name} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={navT("employees")}
        actions={
          <ListActions
            module="employees"
            title={t("importTitle")}
            addLabel={t("add")}
            exportPath={exportPath}
          />
        }
      />
      <ListPanel
        label={navT("employees")}
        query={employees}
        onPage={(page) => change({ page: String(page) })}
        filtered={filters.some((name) => params.has(name))}
        onClear={() => change(Object.fromEntries(filters.map((name) => [name, ""])))}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={dealersT("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <MasterFilter
              kind="department"
              label={t("department")}
              allLabel={listT("all")}
              value={params.get("departmentId") ?? ""}
              onChange={(event) => change({ departmentId: event.target.value })}
            />
            <MasterFilter
              kind="designation"
              label={t("designation")}
              allLabel={listT("all")}
              value={params.get("designationId") ?? ""}
              onChange={(event) => change({ designationId: event.target.value })}
            />
            <StatusSortFilters
              params={params}
              change={change}
              sorts={[
                { value: "name:asc", label: usersT("sort.name:asc") },
                { value: "name:desc", label: usersT("sort.name:desc") },
                { value: "code:asc", label: commonT("code") },
                { value: "joiningDate:desc", label: t("newestJoined") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("employees")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>
    </>
  );
}
