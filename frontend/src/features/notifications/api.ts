import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

/** Where each notice leads: the list with exactly what it counts. */
export const noticeLinks = {
  overdue: "/payments/dues?state=overdue",
  followUps: "/payments/dues?state=followUp",
  backup: "/settings/backups",
  lowStock: "/inventory?low=true",
  orders: "/orders?status=PENDING",
  deliveries: "/orders?open=true",
  payments: "/payments?status=CLAIMED",
  cheques: "/payments?status=PENDING_CLEARANCE",
  returns: "/returns?status=PENDING",
  commissions: "/pricing-rules/commissions?status=REVIEWED",
  purchaseOrders: "/purchase-orders?status=PENDING",
  adjustments: "/inventory/adjustments?status=PENDING",
  productions: "/production?status=PENDING",
  vouchers: "/accounts?status=PENDING",
};

export type Notice = { key: keyof typeof noticeLinks; count: number };

export const noticesKey = ["notifications"];

/**
 * What needs attention now. It is asked again when someone comes back to the window or opens
 * another page, and never by a clock: that would keep a forgotten session signed in for ever.
 */
export const useNotices = () =>
  useQuery({
    queryKey: noticesKey,
    queryFn: () => api<Notice[]>("/notifications"),
    staleTime: 60_000,
  });
