import type { UseQueryResult } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useApiErrorText } from "@/lib/use-api-error-text";

type QueryStateProps<Data> = { query: UseQueryResult<Data>; children: (data: Data) => ReactNode };

/** Loading and error states of anything that is fetched. Data already on screen stays there. */
export function QueryState<Data>({ query, children }: QueryStateProps<Data>) {
  const t = useTranslations("List");
  const errorsT = useTranslations("Errors");
  const errorText = useApiErrorText();

  if (query.data !== undefined) return children(query.data);

  if (query.isError) {
    return (
      <div className="flex flex-col items-start gap-4">
        <Alert>{errorText(query.error)}</Alert>
        <Button variant="secondary" onClick={() => query.refetch()}>
          {errorsT("tryAgain")}
        </Button>
      </div>
    );
  }

  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">{t("loading")}</span>
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="h-11 rounded-lg bg-neutral-soft" />
      ))}
    </div>
  );
}
