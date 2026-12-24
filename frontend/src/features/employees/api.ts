import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { recordApi } from "@/lib/record-api";

type Named = { id: string; name: string };
type Account = Named & { email: string };

export type Employee = {
  id: string;
  code: string;
  name: string;
  designation: Named | null;
  department: Named | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  joiningDate: string | null;
  photoId: string | null;
  user: Account | null;
  isActive: boolean;
};

export type EmployeeInput = {
  code: string | null;
  name: string;
  designationId: string | null;
  departmentId: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  joiningDate: string | null;
  userId: string | null;
  isActive: boolean;
};

export const employeesApi = recordApi<Employee, Employee, EmployeeInput>("employees", [
  "departmentId",
  "designationId",
]);

/** Accounts that no employee is linked to yet. */
export const useFreeUsers = (enabled: boolean) =>
  useQuery({
    queryKey: ["employees", "free-users"],
    queryFn: () => api<Account[]>("/employees/free-users"),
    enabled,
  });

/** A file replaces the photo, null removes it. */
export const useSavePhoto = (id: string) =>
  employeesApi.useChange((file: File | null) =>
    file
      ? api(`/employees/${id}/photo`, { method: "PUT", body: file })
      : api(`/employees/${id}/photo`, { method: "DELETE" }),
  );
