"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/lib/api-client";
import { useApiErrorText } from "@/lib/use-api-error-text";
import type { DealerInput } from "./api";
import type { DealerOption } from "./dealer-select";

type QuickAddDealerModalProps = {
  onClose: () => void;
  onCreated: (dealer: { id: string; name: string; address: string | null }) => void;
};

/** Minimal popup to add a new or walk-in customer without leaving the order form. */
export function QuickAddDealerModal({ onClose, onCreated }: QuickAddDealerModalProps) {
  const t = useTranslations("Orders");
  const dealersT = useTranslations("Dealers");
  const commonT = useTranslations("Common");
  const errorText = useApiErrorText();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [address, setAddress] = useState("");

  const create = useMutation({
    mutationFn: (body: DealerInput) =>
      api<{ id: string; code: string }>("/dealers", { method: "POST", body }),
    onSuccess: (created, body) => {
      queryClient.setQueryData<DealerOption[]>(["dealers", "options"], (current = []) => {
        if (current.some((row) => row.id === created.id)) return current;
        return [
          ...current,
          {
            id: created.id,
            code: created.code,
            name: body.name,
            creditMode: "LIMITED" as const,
            creditDays: 0,
          },
        ].sort((a, b) => a.name.localeCompare(b.name));
      });
      void queryClient.invalidateQueries({ queryKey: ["dealers"] });
      onCreated({ id: created.id, name: body.name, address: body.deliveryAddress });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanAddress = address.trim() || null;
    create.mutate({
      code: null,
      name: cleanName,
      contactPerson: null,
      mobile: mobile.trim() || null,
      email: null,
      billingAddress: cleanAddress,
      deliveryAddress: cleanAddress,
      division: null,
      district: null,
      area: null,
      territoryId: null,
      bin: null,
      tin: null,
      salesExecutiveId: null,
      priceListId: null,
      creditMode: "LIMITED",
      creditLimit: "0",
      creditDays: 0,
      isActive: true,
    });
  }

  return (
    <Modal title={t("quickAddDealer")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={dealersT("name")}
          minLength={2}
          maxLength={150}
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
        <TextField
          label={dealersT("mobile")}
          type="tel"
          maxLength={40}
          value={mobile}
          onChange={(event) => setMobile(event.target.value)}
        />
        <TextAreaField
          label={dealersT("deliveryAddress")}
          rows={2}
          maxLength={500}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
        {create.isError && <Alert>{errorText(create.error)}</Alert>}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={create.isPending}>
            {commonT("cancel")}
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {commonT("save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
