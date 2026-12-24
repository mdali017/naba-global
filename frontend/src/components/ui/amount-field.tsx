import type { ComponentProps } from "react";
import { TextField } from "./text-field";

type AmountFieldProps = ComponentProps<typeof TextField> & { decimals?: number };

/** Takes English or Bangla digits, with or without separators. Read it with amountOf(). */
export function AmountField({ decimals = 2, ...props }: AmountFieldProps) {
  return (
    <TextField
      inputMode="decimal"
      pattern={`[0-9০-৯,]{1,16}(\\.[0-9০-৯]{1,${decimals}})?`}
      autoComplete="off"
      {...props}
    />
  );
}
