"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/lib/api-client";
import type { AmountText } from "@/lib/formatters";
import type { ItemType } from "./api";

export type ItemOption = {
  id: string;
  sku: string;
  name: string;
  type: ItemType;
  size: string | null;
  /** The first one is the unit that stock is counted in. */
  units: { id: string; name: string }[];
  dealerPrice: AmountText;
  /** Missing for users who may not see costs. */
  defaultCost?: string;
};

export const useItems = () =>
  useQuery({
    queryKey: ["products", "options"],
    queryFn: () => api<ItemOption[]>("/products/options"),
  });

type ItemSelectProps = Omit<ComponentProps<typeof SelectField>, "options" | "onChange" | "label"> & {
  label?: string;
  emptyLabel?: string;
  types?: readonly ItemType[];
  /** The saved choice. It stays available, also when it was switched off since. */
  current?: { id: string; name: string; sku: string };
  onChange: (item: ItemOption | undefined) => void;
};

export function ItemSelect({ label, emptyLabel, types, current, onChange, ...props }: ItemSelectProps) {
  const t = useTranslations("Documents");
  const { data = [] } = useItems();
  const items = data.filter((item) => !types || types.includes(item.type));
  const missing = current && !items.some((item) => item.id === current.id);

  return (
    <SelectField
      label={label ?? t("item")}
      onChange={(event) => onChange(items.find((item) => item.id === event.target.value))}
      options={[
        { value: "", label: emptyLabel ?? t("chooseItem") },
        ...(missing ? [{ value: current.id, label: current.name }] : []),
        ...items.map(({ id, name, size }) => ({
          value: id,
          label: `${name}${size ? ` ${size}` : ""}`,
        })),
      ]}
      required
      {...props}
    />
  );
}
