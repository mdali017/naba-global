"use client";

import { useTranslations } from "next-intl";
import { ActiveField } from "@/components/shared/active-field";
import { useLeave } from "@/components/shared/form-dialog";
import { ImageField } from "@/components/shared/image-field";
import { PageHeader } from "@/components/shared/page-header";
import { QueryState } from "@/components/shared/query-state";
import { RecordForm } from "@/components/shared/record-form";
import { Card } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { MasterSelect } from "@/features/masters/master-select";
import { optionalOf, textOf } from "@/lib/form";
import { useSession } from "@/lib/session-context";
import { type Employee, employeesApi, useFreeUsers, useSavePhoto } from "./api";

export function NewEmployeePage() {
  const t = useTranslations("Employees");
  return (
    <>
      <PageHeader title={t("add")} />
      <EmployeeForm />
    </>
  );
}

export function EmployeePage({ id }: { id: string }) {
  const t = useTranslations("Employees");
  const employee = employeesApi.useOne(id);
  return (
    <>
      <PageHeader title={employee.data?.name ?? t("employee")} />
      <QueryState query={employee}>
        {(data) => (
          <div className="space-y-4">
            <EmployeeForm key={data.id} employee={data} />
            <PhotoCard employee={data} />
          </div>
        )}
      </QueryState>
    </>
  );
}

export function EmployeeForm({ employee }: { employee?: Employee }) {
  const t = useTranslations("Employees");
  const dealersT = useTranslations("Dealers");
  const usersT = useTranslations("Users");
  const commonT = useTranslations("Common");
  const leave = useLeave("/employees");
  const editable = useSession().permissions.includes("employees.create");
  const save = employeesApi.useSave(employee?.id);
  const remove = employeesApi.useRemove();
  const { data: freeUsers = [] } = useFreeUsers(editable);
  const account = employee?.user;

  function submit(form: FormData) {
    save.mutate(
      {
        code: optionalOf(form, "code"),
        name: textOf(form, "name"),
        designationId: optionalOf(form, "designationId"),
        departmentId: optionalOf(form, "departmentId"),
        mobile: optionalOf(form, "mobile"),
        email: optionalOf(form, "email"),
        address: optionalOf(form, "address"),
        joiningDate: optionalOf(form, "joiningDate"),
        userId: optionalOf(form, "userId"),
        isActive: !employee || form.has("isActive"),
      },
      { onSuccess: leave },
    );
  }

  return (
    <RecordForm
      listHref="/employees"
      editable={editable}
      save={save}
      onSave={submit}
      remove={
        employee && {
          ...remove,
          name: employee.name,
          onConfirm: (done) => remove.mutate(employee.id, { onSuccess: done }),
        }
      }
    >
      <Card title={dealersT("details")}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <TextField
            label={commonT("code")}
            hint={employee ? undefined : commonT("codeHint")}
            name="code"
            defaultValue={employee?.code}
            maxLength={30}
            autoComplete="off"
          />
          <TextField
            label={usersT("name")}
            name="name"
            defaultValue={employee?.name}
            minLength={2}
            maxLength={100}
            autoComplete="off"
            required
            className="xl:col-span-2"
          />
          <MasterSelect kind="designation" label={t("designation")} name="designationId" current={employee?.designation} />
          <MasterSelect kind="department" label={t("department")} name="departmentId" current={employee?.department} />
          <TextField label={t("joiningDate")} name="joiningDate" type="date" defaultValue={employee?.joiningDate ?? ""} />
          <TextField label={dealersT("mobile")} name="mobile" type="tel" defaultValue={employee?.mobile ?? ""} maxLength={40} autoComplete="off" />
          <TextField label={dealersT("email")} name="email" type="email" defaultValue={employee?.email ?? ""} maxLength={254} autoComplete="off" />
          <SelectField
            label={t("account")}
            hint={t("accountHint")}
            name="userId"
            defaultValue={account?.id ?? ""}
            options={[
              { value: "", label: t("noAccount") },
              ...(account ? [{ value: account.id, label: `${account.name} (${account.email})` }] : []),
              ...freeUsers
                .filter(({ id }) => id !== account?.id)
                .map(({ id, name, email }) => ({ value: id, label: `${name} (${email})` })),
            ]}
          />
          <TextAreaField label={t("address")} name="address" defaultValue={employee?.address ?? ""} maxLength={500} className="md:col-span-2" />
        </div>
        {employee && (
          <div className="mt-4">
            <ActiveField active={employee.isActive} hint={t("activeHint")} />
          </div>
        )}
      </Card>
    </RecordForm>
  );
}

function PhotoCard({ employee }: { employee: Employee }) {
  const t = useTranslations("Employees");
  const editable = useSession().permissions.includes("employees.create");
  const save = useSavePhoto(employee.id);
  if (!editable && !employee.photoId) return null;
  return (
    <Card title={t("photo")}>
      <ImageField
        src={employee.photoId && `/api/v1/employees/${employee.id}/photo?v=${employee.photoId}`}
        alt={employee.name}
        emptyText={t("noPhoto")}
        editable={editable}
        pending={save.isPending}
        error={save.error}
        onChange={(file) => save.mutate(file)}
      />
    </Card>
  );
}
