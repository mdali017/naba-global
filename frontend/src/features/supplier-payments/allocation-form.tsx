"use client";

import { useTranslations } from "next-intl";
import { QueryState } from "@/components/shared/query-state";
import { ShareOutForm } from "@/components/shared/share-out-form";
import { useOpenItems } from "@/features/supplier-bills/api";
import { useFormatters } from "@/lib/use-formatters";
import { supplierPaymentsApi } from "./api";

type AllocationFormProps = {
  paymentId: string;
  supplierId: string;
  /** What there is to share out. */
  available: string;
  /** Address of the action, and the text on its button. */
  path: "post" | "use-advance";
  label: string;
};

/** Which bills an amount will pay. */
export function AllocationForm(props: AllocationFormProps) {
  const { paymentId, supplierId, available, path, label } = props;
  const t = useTranslations("SupplierPayments");
  const billsT = useTranslations("SupplierBills");
  const openingT = useTranslations("Opening");
  const format = useFormatters();
  const openItems = useOpenItems(supplierId);
  const act = supplierPaymentsApi.useAct(paymentId);
  return (
    <QueryState query={openItems}>
      {(items) => (
        <ShareOutForm
          items={items.map((item) => ({
            key: item.billId ?? "opening",
            title: item.number ? `${item.number} (${item.invoiceNumber})` : openingT("title"),
            note: (
              <>
                {item.dueDate && `${billsT("dueDate")}: ${format.date(item.dueDate)}, `}
                {billsT("open")}: {format.money(item.open)}
              </>
            ),
            open: item.open,
            target: { billId: item.billId },
          }))}
          available={available}
          usedLabel={t("forBills")}
          label={label}
          mayBeNothing={path === "post"}
          action={act}
          onSubmit={(allocations) => act.mutate({ path, body: { allocations } })}
        />
      )}
    </QueryState>
  );
}
