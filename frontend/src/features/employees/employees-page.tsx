"use client";

import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { ActiveBadge } from "@/components/shared/active-badge";
import { type Column, DataTable } from "@/components/shared/data-table";
import { FilterBar } from "@/components/shared/filter-bar";
import { FormDialogContext } from "@/components/shared/form-dialog";
import { ListActions } from "@/components/shared/list-actions";
import { ListPanel } from "@/components/shared/list-panel";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { DeleteRecordModal, RowActions } from "@/components/shared/row-actions";
import { StatusSortFilters } from "@/components/shared/status-sort-filters";
import { TwoLines } from "@/components/shared/two-lines";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { MasterFilter } from "@/features/masters/master-select";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Employee, employeesApi } from "./api";
import { EmployeeForm } from "./employee-page";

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
  const editable = useSession().permissions.includes("employees.create");
  const remove = employeesApi.useRemove();
  const [params, change] = useListParams();
  const [viewing, setViewing] = useState<Employee | null>(null);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState<Employee | null>(null);
  const employees = employeesApi.useList(params);
  const offset = employees.data ? (employees.data.page - 1) * employees.data.pageSize : 0;
  const exportPath = employeesApi.useExportPath(params);

  const openDelete = (row: Employee) => {
    remove.reset();
    setDeleting(row);
  };
  const closeDelete = () => {
    remove.reset();
    setDeleting(null);
  };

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
      cell: (row) => (
        <RowActions
          name={row.name}
          onView={() => setViewing(row)}
          onEdit={editable ? () => setEditing(row) : undefined}
          onDelete={editable ? () => openDelete(row) : undefined}
        />
      ),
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

      {viewing && (
        <EmployeeViewModal
          employee={viewing}
          editable={editable}
          onClose={() => setViewing(null)}
          onEdit={(employee) => {
            setViewing(null);
            setEditing(employee);
          }}
        />
      )}

      {editing && <EmployeeEditModal employee={editing} onClose={() => setEditing(null)} />}

      {deleting && (
        <DeleteRecordModal
          name={deleting.name}
          remove={remove}
          onClose={closeDelete}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: closeDelete })}
        />
      )}
    </>
  );
}

function EmployeeViewModal({
  employee,
  editable,
  onClose,
  onEdit,
}: {
  employee: Employee;
  editable: boolean;
  onClose: () => void;
  onEdit: (employee: Employee) => void;
}) {
  const t = useTranslations("Employees");
  const dealersT = useTranslations("Dealers");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const query = employeesApi.useOne(employee.id);
  const data = query.data ?? employee;

  const facts: [label: string, value: string | null | undefined | false][] = [
    [t("designation"), data.designation?.name],
    [t("department"), data.department?.name],
    [t("joiningDate"), data.joiningDate && format.date(data.joiningDate)],
    [dealersT("mobile"), data.mobile],
    [dealersT("email"), data.email],
    [t("account"), data.user && `${data.user.name} (${data.user.email})`],
    [t("address"), data.address],
  ];

  return (
    <Modal title={data.name} onClose={onClose}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <ActiveBadge active={data.isActive} />
          <span>{data.code}</span>
        </div>

        {data.photoId && (
          <div className="grid place-items-center rounded-lg border border-border bg-background p-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- private, needs the session */}
            <img
              src={`/api/v1/employees/${data.id}/photo?v=${data.photoId}`}
              alt={data.name}
              className="max-h-44 max-w-full rounded-md object-contain"
            />
          </div>
        )}

        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm min-[22.5rem]:grid-cols-2">
          {facts
            .filter(([, value]) => Boolean(value))
            .map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted">{label}</dt>
                <dd className="mt-0.5 font-medium wrap-anywhere">{value}</dd>
              </div>
            ))}
        </dl>

        {query.error && <Alert>{errorText(query.error)}</Alert>}

        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("close")}
          </Button>
          {editable && <Button onClick={() => onEdit(data)}>{commonT("edit")}</Button>}
        </FormActions>
      </div>
    </Modal>
  );
}

function EmployeeEditModal({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const titleId = useId();
  const query = employeesApi.useOne(employee.id);
  const dialog = useMemo(() => ({ titleId, close: onClose }), [titleId, onClose]);

  return (
    <Modal title={employee.name} size="xl" onClose={onClose}>
      <FormDialogContext value={dialog}>
        <QueryState query={query}>
          {(detail) => <EmployeeForm key={detail.id} employee={detail} />}
        </QueryState>
      </FormDialogContext>
    </Modal>
  );
}
