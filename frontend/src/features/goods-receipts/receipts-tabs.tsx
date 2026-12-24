import { useTranslations } from "next-intl";
import { SectionTabs } from "@/components/shared/section-tabs";

export function ReceiptsTabs() {
  const t = useTranslations("GoodsReceipts");
  const navT = useTranslations("Nav");
  return (
    <SectionTabs
      label={navT("goodsReceipts")}
      tabs={[
        { label: t("receiptsTab"), href: "/goods-receipts" },
        { label: t("returnsTab"), href: "/goods-receipts/returns" },
      ]}
    />
  );
}
