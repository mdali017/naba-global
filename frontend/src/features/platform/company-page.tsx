"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type SubmitEvent, useState } from "react";
import { type Column, DataTable } from "@/components/shared/data-table";
import { useLeave } from "@/components/shared/form-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormActions, Modal } from "@/components/ui/modal";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { PasswordLinkDialog } from "@/features/users/password-link-dialog";
import type { PasswordLink } from "@/features/users/types";
import { UserStatusBadge } from "@/features/users/user-status-badge";
import { optionalOf, textOf } from "@/lib/form";
import { useApiErrorText } from "@/lib/use-api-error-text";
import { useFormatters } from "@/lib/use-formatters";
import {
  type CompanyDetail,
  type CompanyInput,
  type Plan,
  useAddCompany,
  useCompany,
  useInviteAdmin,
  useOpenSupport,
  usePlans,
  useSaveCompany,
  useSetStatus,
} from "./api";
import { AccessBadge, CopyBadge, StatusBadge } from "./company-badges";

function TermsFields({ company, plans }: { company?: CompanyDetail; plans: Plan[] }) {
  const t = useTranslations("Platform");
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TextField
        label={t("name")}
        name="name"
        defaultValue={company?.name}
        minLength={2}
        maxLength={150}
        autoComplete="off"
        required
      />
      <SelectField
        label={t("plan")}
        name="planId"
        defaultValue={company?.plan?.id ?? ""}
        options={[
          { value: "", label: t("noPlan") },
          ...plans.map(({ id, name }) => ({ value: id, label: name })),
        ]}
      />
      <TextField
        label={t("userLimit")}
        hint={t("userLimitHint")}
        name="userLimit"
        type="number"
        min={1}
        max={100_000}
        defaultValue={company?.userLimit ?? ""}
      />
      <TextField
        label={t("paidUntil")}
        hint={t("paidUntilHint")}
        name="paidUntil"
        type="date"
        defaultValue={company?.paidUntil ?? ""}
      />
      <TextField
        label={t("graceDays")}
        hint={t("graceDaysHint")}
        name="graceDays"
        type="number"
        min={0}
        max={365}
        defaultValue={company?.graceDays ?? 15}
        required
      />
    </div>
  );
}

const readTerms = (form: FormData): CompanyInput => ({
  name: textOf(form, "name"),
  planId: optionalOf(form, "planId"),
  userLimit: Number(form.get("userLimit")) || null,
  paidUntil: optionalOf(form, "paidUntil"),
  graceDays: Number(form.get("graceDays")),
});

export function NewCompanyPage() {
  const t = useTranslations("Platform");
  const leave = useLeave("/platform");
  const plans = usePlans();
  const add = useAddCompany();
  const [invited, setInvited] = useState<{ name: string; link: PasswordLink }>();

  function submit(form: FormData) {
    const adminName = textOf(form, "adminName");
    add.mutate(
      { ...readTerms(form), adminName, adminEmail: textOf(form, "adminEmail") },
      { onSuccess: ({ passwordLink }) => setInvited({ name: adminName, link: passwordLink }) },
    );
  }

  return (
    <>
      <PageHeader title={t("addCompany")} />
      <QueryState query={plans}>
        {(list) => (
          <RecordForm listHref="/platform" editable save={add} onSave={submit}>
            <Card title={t("terms")}>
              <TermsFields plans={list} />
            </Card>
            <Card title={t("firstAdmin")}>
              <div className="grid gap-4 md:grid-cols-2">
                <TextField label={t("adminName")} name="adminName" minLength={2} maxLength={100} autoComplete="off" required />
                <TextField label={t("adminEmail")} name="adminEmail" type="email" maxLength={254} autoComplete="off" required />
              </div>
            </Card>
          </RecordForm>
        )}
      </QueryState>
      {invited && (
        <PasswordLinkDialog
          name={invited.name}
          link={invited.link}
          onClose={leave}
        />
      )}
    </>
  );
}

export function CompanyPage({ id }: { id: string }) {
  const t = useTranslations("Platform");
  const company = useCompany(id);
  const plans = usePlans();
  return (
    <>
      <PageHeader
        title={company.data?.name ?? t("company")}
        meta={
          company.data && (
            <>
              <StatusBadge status={company.data.status} />
              <AccessBadge access={company.data.access} />
              <CopyBadge copyOf={company.data.copyOf} />
            </>
          )
        }
      />
      <QueryState query={company}>
        {(data) => (
          <div className="space-y-4">
            <QueryState query={plans}>
              {(list) => <EditCompany company={data} plans={list} />}
            </QueryState>
            <AdminsCard company={data} />
            <SupportCard company={data} />
            <StatusCard company={data} />
          </div>
        )}
      </QueryState>
    </>
  );
}

function EditCompany({ company, plans }: { company: CompanyDetail; plans: Plan[] }) {
  const t = useTranslations("Platform");
  const router = useRouter();
  const save = useSaveCompany(company.id);
  return (
    <RecordForm
      listHref="/platform"
      editable
      save={save}
      onSave={(form) =>
        save.mutate(readTerms(form), { onSuccess: () => router.replace("/platform") })
      }
    >
      <Card title={t("terms")}>
        <TermsFields company={company} plans={plans} />
      </Card>
    </RecordForm>
  );
}

function AdminsCard({ company }: { company: CompanyDetail }) {
  const t = useTranslations("Platform");
  const [inviting, setInviting] = useState(false);
  const [invited, setInvited] = useState<{ name: string; link: PasswordLink }>();
  const columns: Column<CompanyDetail["admins"][number]>[] = [
    { key: "name", header: t("adminName"), cell: (row) => row.name },
    { key: "email", header: t("adminEmail"), cell: (row) => row.email },
    { key: "status", header: t("status"), cell: (row) => <UserStatusBadge status={row.status} /> },
  ];

  return (
    <Card
      title={t("admins")}
      action={
        <Button variant="secondary" onClick={() => setInviting(true)}>
          {t("invite")}
        </Button>
      }
    >
      <DataTable
        caption={t("admins")}
        columns={columns}
        rows={company.admins}
        rowKey={(row) => row.email}
        emptyText="–"
      />
      {inviting && (
        <InviteDialog
          companyId={company.id}
          onClose={() => setInviting(false)}
          onLink={(name, link) => {
            setInviting(false);
            setInvited({ name, link });
          }}
        />
      )}
      {invited && (
        <PasswordLinkDialog
          name={invited.name}
          link={invited.link}
          onClose={() => setInvited(undefined)}
        />
      )}
    </Card>
  );
}

type InviteDialogProps = {
  companyId: string;
  onClose: () => void;
  onLink: (name: string, link: PasswordLink) => void;
};

function InviteDialog({ companyId, onClose, onLink }: InviteDialogProps) {
  const t = useTranslations("Platform");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const invite = useInviteAdmin(companyId);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = textOf(form, "name");
    invite.mutate(
      { name, email: textOf(form, "email") },
      { onSuccess: (link) => onLink(name, link) },
    );
  }

  return (
    <Modal title={t("invite")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-muted">{t("inviteHint")}</p>
        <TextField label={t("adminName")} name="name" minLength={2} maxLength={100} autoComplete="off" required />
        <TextField label={t("adminEmail")} name="email" type="email" maxLength={254} autoComplete="off" required />
        {invite.isError && <Alert>{errorText(invite.error)}</Alert>}
        <FormActions>
          <Button variant="secondary" onClick={onClose}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={invite.isPending}>
            {commonT(invite.isPending ? "saving" : "save")}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function SupportCard({ company }: { company: CompanyDetail }) {
  const t = useTranslations("Platform");
  const errorText = useApiErrorText();
  const format = useFormatters();
  const open = useOpenSupport(company.id);
  const { support } = company;

  return (
    <Card title={t("support")}>
      {support ? (
        <div className="space-y-4">
          <p className="text-sm">
            {t("supportUntil", {
              time: format.dateTime(support.expiresAt),
              reason: support.reason,
            })}
          </p>
          <Button
            variant="secondary"
            disabled={open.isPending}
            onClick={() =>
              open.mutate(undefined, {
                // A full page load: the whole app is about that company now.
                onSuccess: () => window.location.assign(new URL("/", window.location.origin)),
              })
            }
          >
            {t("openSupport")}
          </Button>
          {open.isError && <Alert>{errorText(open.error)}</Alert>}
        </div>
      ) : (
        <p className="max-w-2xl text-sm text-muted">{t("noSupport")}</p>
      )}
    </Card>
  );
}

function StatusCard({ company }: { company: CompanyDetail }) {
  const t = useTranslations("Platform");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const setStatus = useSetStatus(company.id);
  const [asking, setAsking] = useState(false);
  const activate = company.status === "SUSPENDED";
  const label = t(activate ? "activate" : "suspend");

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = textOf(new FormData(event.currentTarget), "reason");
    setStatus.mutate({ active: activate, reason }, { onSuccess: () => setAsking(false) });
  }

  return (
    <Card title={t("status")}>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {t(activate ? "activateText" : "suspendText")}
      </p>
      <Button variant={activate ? "secondary" : "danger"} onClick={() => setAsking(true)}>
        {label}
      </Button>
      {asking && (
        <Modal title={`${label}: ${company.name}`} onClose={() => setAsking(false)}>
          <form onSubmit={submit} className="space-y-4">
            <TextField label={t("reason")} name="reason" minLength={3} maxLength={300} autoComplete="off" required />
            {setStatus.isError && <Alert>{errorText(setStatus.error)}</Alert>}
            <FormActions>
              <Button variant="secondary" onClick={() => setAsking(false)}>
                {commonT("cancel")}
              </Button>
              <Button
                type="submit"
                variant={activate ? "primary" : "danger"}
                disabled={setStatus.isPending}
              >
                {label}
              </Button>
            </FormActions>
          </form>
        </Modal>
      )}
    </Card>
  );
}
