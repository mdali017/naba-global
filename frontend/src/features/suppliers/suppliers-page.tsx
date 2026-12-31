"use client";

import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { ActiveBadge } from "@/components/shared/active-badge";
import { useBalanceText } from "@/components/shared/balance";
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
import { Button, ButtonLink } from "@/components/ui/button";
import { FormActions, Modal } from "@/components/ui/modal";
import { useSession } from "@/lib/session-context";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import { useListParams } from "@/lib/use-list-params";
import { type Supplier, suppliersApi } from "./api";
import { SupplierForm } from "./supplier-page";

export function SuppliersPage() {
  const t = useTranslations("Suppliers");
  const dealersT = useTranslations("Dealers");
  const navT = useTranslations("Nav");
  const tableT = useTranslations("Table");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const balanceText = useBalanceText("suppliers");
  const editable = useSession().permissions.includes("suppliers.create");
  const remove = suppliersApi.useRemove();
  const [params, change] = useListParams();
  const [viewing, setViewing] = useState<Supplier | null>(null);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [deleting, setDeleting] = useState<Supplier | null>(null);
  const suppliers = suppliersApi.useList(params);
  const offset = suppliers.data ? (suppliers.data.page - 1) * suppliers.data.pageSize : 0;
  const exportPath = suppliersApi.useExportPath(params);

  const openDelete = (row: Supplier) => {
    remove.reset();
    setDeleting(row);
  };
  const closeDelete = () => {
    remove.reset();
    setDeleting(null);
  };

  const columns: Column<Supplier>[] = [
    {
      key: "serial",
      header: tableT("serial"),
      nowrap: true,
      cell: (_, index) => format.number(offset + index + 1),
    },
    {
      key: "name",
      header: usersT("name"),
      cell: (row) => (
        <TwoLines first={row.name} second={[row.code, row.mobile].filter(Boolean).join(" · ")} />
      ),
    },
    { key: "contact", header: dealersT("contactPerson"), cell: (row) => row.contactPerson ?? "–" },
    {
      key: "balance",
      header: t("balance"),
      align: "end",
      cell: (row) => {
        const { label, amount } = balanceText(row.balance);
        return <TwoLines first={amount} second={label} />;
      },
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
        title={navT("suppliers")}
        actions={
          <ListActions
            module="suppliers"
            title={t("importTitle")}
            addLabel={t("add")}
            exportPath={exportPath}
          />
        }
      />
      <ListPanel
        label={navT("suppliers")}
        query={suppliers}
        onPage={(page) => change({ page: String(page) })}
        filtered={params.has("search") || params.has("status")}
        onClear={() => change({ search: "", status: "" })}
        filters={
          <FilterBar
            search={params.get("search") ?? ""}
            searchHint={dealersT("searchHint")}
            onSearch={(search) => change({ search })}
          >
            <StatusSortFilters
              params={params}
              change={change}
              sorts={[
                { value: "name:asc", label: usersT("sort.name:asc") },
                { value: "name:desc", label: usersT("sort.name:desc") },
                { value: "code:asc", label: commonT("code") },
                { value: "createdAt:desc", label: usersT("sort.createdAt:desc") },
              ]}
            />
          </FilterBar>
        }
      >
        {(rows) => (
          <DataTable
            caption={navT("suppliers")}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
          />
        )}
      </ListPanel>

      {viewing && (
        <SupplierViewModal
          supplier={viewing}
          editable={editable}
          onClose={() => setViewing(null)}
          onEdit={(supplier) => {
            setViewing(null);
            setEditing(supplier);
          }}
        />
      )}

      {editing && <SupplierEditModal supplier={editing} onClose={() => setEditing(null)} />}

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

function SupplierViewModal({
  supplier,
  editable,
  onClose,
  onEdit,
}: {
  supplier: Supplier;
  editable: boolean;
  onClose: () => void;
  onEdit: (supplier: Supplier) => void;
}) {
  const t = useTranslations("Suppliers");
  const dealersT = useTranslations("Dealers");
  const openingT = useTranslations("Opening");
  const commonT = useTranslations("Common");
  const format = useFormatters();
  const errorText = useApiErrorText();
  const balanceText = useBalanceText("suppliers");
  const query = suppliersApi.useOne(supplier.id);
  const detail = query.data;
  const data = detail ?? supplier;
  const balance = balanceText(data.balance);
  const opening = detail?.opening && balanceText(detail.opening.amount);

  const facts: [label: string, value: string | null | undefined | false][] = [
    [dealersT("contactPerson"), data.contactPerson],
    [dealersT("mobile"), data.mobile],
    [dealersT("email"), data.email],
    [dealersT("bin"), data.bin],
    [t("paymentDays"), data.paymentDays > 0 && format.number(data.paymentDays)],
    [t("address"), data.address],
    [t("bankDetails"), data.bankDetails],
  ];

  return (
    <Modal title={data.name} onClose={onClose}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <ActiveBadge active={data.isActive} />
          <span>{data.code}</span>
        </div>

        <div className="grid grid-cols-1 gap-2 min-[22.5rem]:grid-cols-2">
          <div className="min-w-0 rounded-lg border border-border bg-background p-3">
            <p className="text-xs text-muted">{balance.label}</p>
            <p className="numeric mt-0.5 text-sm font-semibold wrap-anywhere">{balance.amount}</p>
          </div>
          {opening && (
            <div className="min-w-0 rounded-lg border border-border bg-background p-3">
              <p className="text-xs text-muted">{openingT("title")}</p>
              <p className="numeric mt-0.5 text-sm font-semibold wrap-anywhere">{opening.amount}</p>
              <p className="text-xs text-muted">
                {opening.label}, {format.date(detail!.opening!.date)}
              </p>
            </div>
          )}
        </div>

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
          <ButtonLink variant="secondary" href={`/suppliers/${data.id}`}>
            {commonT("open")}
          </ButtonLink>
          {editable && <Button onClick={() => onEdit(data)}>{commonT("edit")}</Button>}
        </FormActions>
      </div>
    </Modal>
  );
}

function SupplierEditModal({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const titleId = useId();
  const query = suppliersApi.useOne(supplier.id);
  const dialog = useMemo(() => ({ titleId, close: onClose }), [titleId, onClose]);

  return (
    <Modal title={supplier.name} size="xl" onClose={onClose}>
      <FormDialogContext value={dialog}>
        <QueryState query={query}>
          {(detail) => <SupplierForm key={detail.id} supplier={detail} />}
        </QueryState>
      </FormDialogContext>
    </Modal>
  );
}
