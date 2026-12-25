/** Where the document behind a journal or movement can be opened, and who may. */
export const documentLinks: Record<
  string,
  | {
      path: string;
      permission: string;
      /** What comes after the id. */
      after?: string;
    }
  | undefined
> = {
  voucher: { path: "/accounts", permission: "accounts.view" },
  salary: { path: "/salary-payments", permission: "salaryPayments.view" },
  salaryPayment: { path: "/salary-payments/payments", permission: "salaryPayments.view" },
  goodsReceipt: { path: "/goods-receipts", permission: "goodsReceipts.view" },
  purchaseReturn: { path: "/goods-receipts/returns", permission: "goodsReceipts.view" },
  supplierBill: { path: "/supplier-bills", permission: "supplierBills.view" },
  supplierPayment: { path: "/supplier-payments", permission: "supplierPayments.view" },
  stockAdjustment: { path: "/inventory/adjustments", permission: "inventory.view" },
  production: { path: "/production", permission: "production.view" },
  challan: { path: "/deliveries", permission: "deliveries.view" },
  invoice: { path: "/invoices", permission: "invoices.view" },
  creditNote: { path: "/returns", permission: "returns.view" },
  receipt: { path: "/payments", permission: "payments.view" },
  dealerRefund: { path: "/payments/refunds", permission: "payments.view" },
  commission: { path: "/pricing-rules/commissions", permission: "pricingRules.view" },
  dealer: { path: "/dealers", permission: "dealers.view" },
  supplier: { path: "/suppliers", permission: "suppliers.view" },
  purchaseOrder: { path: "/purchase-orders", permission: "purchaseOrders.view" },
  employee: { path: "/employees", permission: "employees.view" },
  /** The stock card of an item. */
  item: { path: "/inventory", permission: "inventory.view" },
  /** The id is that of the dealer. */
  dealerDues: { path: "/payments/dues", permission: "payments.view" },
  dealerStatement: { path: "/payments/dues", permission: "payments.view", after: "/statement" },
};
