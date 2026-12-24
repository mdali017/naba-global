/** Everything that gets a number of its own, with the numbering a new company starts with. */
export const documentDefaults = {
  order: { prefix: "SO-", digits: 5 },
  challan: { prefix: "DC-", digits: 5 },
  invoice: { prefix: "INV-", digits: 5 },
  creditNote: { prefix: "CN-", digits: 5 },
  receipt: { prefix: "MR-", digits: 5 },
  dealerRefund: { prefix: "RF-", digits: 5 },
  commission: { prefix: "CM-", digits: 5 },
  purchaseOrder: { prefix: "PO-", digits: 5 },
  goodsReceipt: { prefix: "GRN-", digits: 5 },
  supplierBill: { prefix: "SB-", digits: 5 },
  supplierPayment: { prefix: "SP-", digits: 5 },
  purchaseReturn: { prefix: "RT-", digits: 5 },
  stockAdjustment: { prefix: "ADJ-", digits: 5 },
  production: { prefix: "PR-", digits: 5 },
  voucher: { prefix: "VC-", digits: 5 },
  salary: { prefix: "SL-", digits: 5 },
  salaryPayment: { prefix: "PY-", digits: 5 },
  journal: { prefix: "JV-", digits: 5 },
  dealer: { prefix: "D-", digits: 4 },
  supplier: { prefix: "S-", digits: 4 },
  employee: { prefix: "E-", digits: 4 },
} as const;

export type DocumentType = keyof typeof documentDefaults;

export const documentTypes = Object.keys(documentDefaults) as DocumentType[];

export const formatNumber = (prefix: string, digits: number, value: number) =>
  prefix + String(value).padStart(digits, "0");
