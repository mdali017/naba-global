import { useTranslations } from "next-intl";
import { Totals } from "@/components/shared/totals";
import { Alert } from "@/components/ui/alert";
import { useFormatters } from "@/lib/use-formatters";
import type { Credit } from "./api";

/** What the dealer would owe with this order, next to what they may owe. */
export function CreditCheck({ credit }: { credit: Credit }) {
  const t = useTranslations("Credit");
  const modeT = useTranslations("CreditModes");
  const format = useFormatters();
  const { mode, problems } = credit;

  return (
    <div className="space-y-4">
      <div className="max-w-md">
        <Totals
          rows={[
            [t("outstanding"), format.money(credit.outstanding)],
            [t("unbilled"), format.money(credit.unbilled)],
            [t("thisOrder"), format.money(credit.orderTotal)],
          ]}
          total={[t("together"), format.money(credit.exposure)]}
        />
        <p className="mt-2 flex justify-between gap-4 text-sm">
          <span className="text-muted">{t("limit")}</span>
          <span className="numeric">
            {mode === "LIMITED" ? format.money(credit.limit) : modeT(mode)}
          </span>
        </p>
      </div>
      {problems.length === 0 ? (
        <p className="text-sm">{t("fits")}</p>
      ) : (
        <Alert>
          <ul className="space-y-1">
            {problems.map((problem) => (
              <li key={problem}>
                {t(`problems.${problem === "LIMIT" && mode === "CASH_ONLY" ? "CASH" : problem}`, {
                  overdue: format.money(credit.overdue),
                  days: format.number(credit.days),
                })}
              </li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  );
}
