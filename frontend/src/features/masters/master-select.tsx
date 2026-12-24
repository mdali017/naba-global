"use client";

import type { ComponentProps } from "react";
import { SelectField } from "@/components/ui/select-field";
import { type MasterKind, useMasters } from "./api";

type MasterSelectProps = Omit<ComponentProps<typeof SelectField>, "options" | "defaultValue"> & {
  kind: MasterKind;
  /** The saved choice. It stays available, also when it was switched off since. */
  current?: { id: string; name: string } | null;
  /** Text of the empty choice. */
  emptyLabel?: string;
};

export function MasterSelect({ kind, current, emptyLabel = "–", ...props }: MasterSelectProps) {
  const { data = [] } = useMasters(kind);
  const choices = data.filter((entry) => entry.isActive && entry.id !== current?.id);

  return (
    <SelectField
      defaultValue={current?.id ?? ""}
      options={[
        { value: "", label: emptyLabel },
        ...(current ? [{ value: current.id, label: current.name }] : []),
        ...choices.map(({ id, name }) => ({ value: id, label: name })),
      ]}
      {...props}
    />
  );
}

/** The same list as a filter above a table, where every entry can be chosen. */
export function MasterFilter({
  kind,
  ...props
}: Omit<ComponentProps<typeof SelectField>, "options"> & { kind: MasterKind; allLabel: string }) {
  const { data = [] } = useMasters(kind);
  const { allLabel, ...rest } = props;
  return (
    <SelectField
      options={[
        { value: "", label: allLabel },
        ...data.map(({ id, name }) => ({ value: id, label: name })),
      ]}
      {...rest}
    />
  );
}
