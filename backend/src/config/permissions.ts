/** Every action the SRD lists, per module. "create" also covers editing a draft. */
export const permissionActions = {
  dashboard: ["view"],
  dealers: ["view", "create", "export"],
  /** "override" approves an order against the credit rules. */
  orders: ["view", "create", "approve", "override", "export"],
  deliveries: ["view", "create", "post"],
  invoices: ["view", "export"],
  returns: ["view", "create", "approve"],
  payments: ["view", "create", "post", "reverse", "export"],
  pricingRules: ["view", "create", "approve"],
  suppliers: ["view", "create", "export"],
  purchaseOrders: ["view", "create", "approve", "export"],
  goodsReceipts: ["view", "create", "post", "reverse"],
  supplierBills: ["view", "create", "post", "reverse"],
  supplierPayments: ["view", "create", "post", "reverse"],
  products: ["view", "create", "export"],
  inventory: ["view", "create", "approve", "export"],
  production: ["view", "create", "approve", "reverse"],
  accounts: ["view", "create", "approve", "post", "reverse", "export"],
  reports: ["view", "export"],
  employees: ["view", "create", "export"],
  salaryPayments: ["view", "create", "post", "reverse"],
  settings: ["view", "create"],
  users: ["view", "create"],
  auditLog: ["view", "export"],
  cost: ["view"],
  profit: ["view"],
} as const;

type Actions = typeof permissionActions;

export type Permission = { [M in keyof Actions]: `${M}.${Actions[M][number]}` }[keyof Actions];

export const allPermissions = Object.entries(permissionActions).flatMap(([module, names]) =>
  names.map((name) => `${module}.${name}` as Permission),
);

/** Modules a company can do without, such as production for a trading business. */
export const optionalModules = [
  "production",
  "pricingRules",
  "employees",
  "salaryPayments",
] as const satisfies (keyof Actions)[];
export type OptionalModule = (typeof optionalModules)[number];

export type SystemRole = "admin" | "accounts" | "sales" | "factory";

/** Starting permissions of the built-in roles, from the SRD's "User Roles and Permissions". */
export const systemRoles: Record<
  SystemRole,
  { name: string; permissions: Permission[]; assignedOnly?: boolean }
> = {
  admin: { name: "Company Admin", permissions: allPermissions },
  accounts: {
    name: "Accounts",
    permissions: [
      "dashboard.view",
      "dealers.view",
      "orders.view",
      "orders.create",
      "deliveries.view",
      "invoices.view",
      "invoices.export",
      "returns.view",
      "payments.view",
      "payments.create",
      "payments.post",
      "payments.export",
      "suppliers.view",
      "purchaseOrders.view",
      "goodsReceipts.view",
      "supplierBills.view",
      "supplierBills.create",
      "supplierBills.post",
      "supplierPayments.view",
      "supplierPayments.create",
      "supplierPayments.post",
      "products.view",
      "inventory.view",
      "accounts.view",
      "accounts.create",
      "accounts.post",
      "accounts.export",
      "reports.view",
      "reports.export",
      "employees.view",
      "salaryPayments.view",
      "salaryPayments.create",
      "salaryPayments.post",
      "cost.view",
      "profit.view",
    ],
  },
  sales: {
    name: "Sales Executive",
    assignedOnly: true,
    permissions: [
      "dashboard.view",
      "dealers.view",
      "orders.view",
      "orders.create",
      "deliveries.view",
      "invoices.view",
      "returns.view",
      "payments.view",
      "payments.create",
      "products.view",
      "inventory.view",
    ],
  },
  factory: {
    name: "Factory / Store Manager",
    permissions: [
      "dashboard.view",
      "orders.view",
      "deliveries.view",
      "deliveries.create",
      "deliveries.post",
      "purchaseOrders.view",
      "goodsReceipts.view",
      "goodsReceipts.create",
      "goodsReceipts.post",
      "products.view",
      "inventory.view",
      "inventory.create",
      "production.view",
      "production.create",
    ],
  },
};
