import type { DocumentStatus } from "@/components/shared/document-status-badge";
import type { Dealer } from "@/features/orders/api";
import { documentApi } from "@/lib/document-api";
import type { AmountText } from "@/lib/formatters";

type Named = { id: string; name: string };

export type Delivery = {
  id: string;
  number: string;
  date: string;
  status: DocumentStatus;
  driver: string | null;
  vehicle: string | null;
  dealer: Dealer;
  order: { id: string; number: string };
  /** Missing until it is posted, and for users who may not see invoices. */
  invoice: { id: string; number: string } | null;
};

export type DeliveryDetail = Omit<Delivery, "order"> & {
  order: { id: string; number: string; deliveryAddress: string | null };
  contact: string | null;
  note: string | null;
  lines: {
    id: string;
    orderLineId: string;
    item: Named & { sku: string };
    unit: Named;
    ordered: AmountText;
    quantity: AmountText;
  }[];
};

export type DeliveryInput = {
  orderId: string;
  date: string;
  driver: string | null;
  vehicle: string | null;
  contact: string | null;
  note: string | null;
  lines: { orderLineId: string; quantity: string }[];
};

export const deliveriesApi = documentApi<Delivery, DeliveryDetail, DeliveryInput>("deliveries");
