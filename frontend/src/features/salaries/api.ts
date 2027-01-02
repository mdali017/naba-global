import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { PaymentMethod } from "@/features/money-accounts/payment-methods";
import { api } from "@/lib/api-client";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

type Employee = { id: string; code: string; name: string };

/** Money that was handed out: a part of a salary, or an advance. */
export type Payout = {
  id: string;
  number: string;
  date: string;
  amount: AmountText;
  method: PaymentMethod;
  reference: string | null;
  status: DocumentStatus;
  account: { id: string; name: string };
  employee: Employee;
  /** Empty for an advance. */
  salary: { id: string; number: string; month: string } | null;
};

export type Salary = {
  id: string;
  number: string;
  /** Such as 2026-12. */
  month: string;
  employee: Employee;
  payable: AmountText;
  deduction: AmountText;
  advanceUsed: AmountText;
  toPay: AmountText;
  paid: AmountText;
  open: AmountText;
  status: DocumentStatus;
};
export type SalaryDetail = Salary & { note: string | null; payments: Payout[] };

export type SalaryInput = {
  employeeId: string;
  month: string;
  payable: string;
  deduction: string;
  advanceUsed: string;
  note: string | null;
};
export type AdvanceInput = {
  employeeId: string;
  date: string;
  amount: string;
  method: PaymentMethod;
  accountId: string;
  reference: string | null;
};

export const salariesApi = documentApi<Salary, SalaryDetail, SalaryInput>("salaries", [
  "employeeId",
  "month",
]);
export const payoutsApi = documentApi<Payout, Payout, AdvanceInput>("salary-payments", [
  "employeeId",
  "kind",
]);

export type Person = Employee & {
  isActive: boolean;
  /** What this person had in advance and still has to work off. */
  advance: AmountText;
};
export type DirectSalaryInput = SalaryInput & {
  id: string;
  payment?: {
    date?: string;
    amount: string;
    method: PaymentMethod;
    accountId: string;
    reference: string | null;
  };
};

export const usePeople = () =>
  useQuery({ queryKey: ["salaries", "people"], queryFn: () => api<Person[]>("/salaries/people") });

const refreshSalaryRelated = (queryClient: ReturnType<typeof useQueryClient>) => {
  for (const key of ["salaries", "salary-payments", "money-accounts", "accounts", "reports", "dashboard"]) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
};

export const useCreateDirectSalary = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: DirectSalaryInput) =>
      api<{ id: string; number: string }>("/salaries/direct", { method: "POST", body }),
    onSuccess: () => refreshSalaryRelated(queryClient),
  });
};

export const usePaySalary = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      salaryId,
      ...body
    }: {
      salaryId: string;
      id: string;
      date: string;
      amount: string;
      method: PaymentMethod;
      accountId: string;
      reference: string | null;
    }) =>
      api<{ id: string; number: string }>(`/salaries/${salaryId}/pay`, { method: "POST", body }),
    onSuccess: () => refreshSalaryRelated(queryClient),
  });
};
