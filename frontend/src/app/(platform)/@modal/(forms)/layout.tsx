import type { ReactNode } from "react";
import { FormDialog } from "@/components/shared/form-dialog";

/**
 * A link to a "new" page opens it here, on top of the page with the link. The page itself is the
 * same one: a reload, a new tab or a pasted address shows it in full.
 */
export default function FormsLayout({ children }: { children: ReactNode }) {
  return <FormDialog>{children}</FormDialog>;
}
