/** Text of a form field, without the spaces around it. A missing or disabled field gives "". */
export const textOf = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** The same, with null for an empty field. */
export const optionalOf = (form: FormData, name: string) => textOf(form, name) || null;

/** An amount as the API wants it: English digits, no separators. An empty field is zero. */
export const amountOf = (form: FormData, name: string) => toAmount(textOf(form, name));

export const toAmount = (text: string) =>
  text
    .replace(/[০-৯]/g, (digit) => String("০১২৩৪৫৬৭৮৯".indexOf(digit)))
    .replace(/[,\s]/g, "") || "0";

/** An amount from the API for a form field: "1200.50" stays, "20.0000" becomes "20". */
export const trimAmount = (text: string) => (text.includes(".") ? text.replace(/\.?0+$/, "") : text);
