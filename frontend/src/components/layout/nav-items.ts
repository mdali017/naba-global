import {
  Activity,
  ArchiveRestore,
  Boxes,
  Building2,
  Factory,
  Landmark,
  Layers,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Settings,
  ShoppingCart,
  Store,
  Users,
} from "lucide-react";
import type en from "@/messages/en.json";

export type NavLabel = keyof typeof en.Nav;
export type Phase = "M1" | "M2" | "M3" | "M4";

export type NavLink = {
  label: NavLabel;
  href: string;
  phase: Phase;
  /** Sidebar text when it differs from the permission/module name. */
  title?: NavLabel;
  /** When set, all listed permissions are required instead of `${label}.view`. */
  requiresAll?: string[];
  /** When set, at least one listed permission is required as well. */
  requiresAny?: string[];
};
export type NavGroup = { label: NavLabel; icon: LucideIcon; links: NavLink[] };
export type TopNavLink = {
  label: NavLabel;
  href: string;
  icon: LucideIcon;
  permission?: string;
};

/** The menu of the platform. It has no groups. */
export const platformLinks = [
  { label: "companies", href: "/platform", icon: Building2 },
  { label: "plans", href: "/platform/plans", icon: Layers },
  { label: "restores", href: "/platform/restores", icon: ArchiveRestore },
  { label: "activity", href: "/platform/activity", icon: Activity },
] as const;

export const dashboardLink = { label: "dashboard", href: "/", icon: LayoutDashboard } as const;

export const companyTopLinks: TopNavLink[] = [
  dashboardLink,
  {
    label: "products",
    href: "/products?type=FINISHED_GOOD",
    icon: Package,
    permission: "products.view",
  },
  {
    label: "dealers",
    href: "/dealers",
    icon: Store,
    permission: "dealers.view",
  },
];

export function visibleTopLinks(permissions: string[]) {
  return companyTopLinks.filter(
    (link) => !link.permission || permissions.includes(link.permission),
  );
}

/**
 * `phase` is the build phase from the SRD roadmap.
 * Labels match the API's permission names: "orders" needs "orders.view".
 */
export const navGroups: NavGroup[] = [
  {
    label: "sales",
    icon: Store,
    links: [
      { label: "dealers", href: "/dealers", phase: "M1" },
      { label: "orders", href: "/orders", phase: "M3" },
      { label: "deliveries", href: "/deliveries", phase: "M3" },
      { label: "invoices", href: "/invoices", phase: "M3" },
      { label: "returns", href: "/returns", phase: "M3" },
      { label: "payments", href: "/payments", phase: "M3" },
      // Temporarily hidden from the sidebar; routes remain intact if needed later.
    ],
  },
  {
    label: "purchase",
    icon: ShoppingCart,
    links: [
      { label: "suppliers", href: "/suppliers", phase: "M1" },
      { label: "purchaseOrders", href: "/purchase-orders", phase: "M2" },
      { label: "goodsReceipts", href: "/goods-receipts", phase: "M2" },
      { label: "supplierBills", href: "/supplier-bills", phase: "M2" },
      { label: "supplierPayments", href: "/supplier-payments", phase: "M2" },
    ],
  },
  {
    label: "factory",
    icon: Factory,
    links: [
      { label: "products", href: "/products", phase: "M1" },
      { label: "inventory", href: "/inventory", phase: "M2" },
      { label: "production", href: "/production", phase: "M2" },
    ],
  },
  {
    label: "finance",
    icon: Landmark,
    links: [
      { label: "accounts", href: "/accounts", phase: "M4" },
      {
        label: "salesReport",
        href: "/finance/sales-report",
        phase: "M4",
        requiresAll: ["reports.view", "invoices.view"],
      },
      {
        label: "productionReport",
        href: "/finance/production-report",
        phase: "M4",
        requiresAll: ["reports.view"],
        requiresAny: ["production.view", "accounts.view"],
      },
      { label: "reports", href: "/reports", phase: "M4" },
    ],
  },
  {
    label: "people",
    icon: Users,
    links: [
      { label: "employees", href: "/employees", phase: "M1" },
      { label: "salaryPayments", href: "/salary-payments", phase: "M4" },
    ],
  },
  {
    label: "administration",
    icon: Settings,
    links: [
      { label: "settings", href: "/settings", phase: "M1" },
      { label: "users", href: "/users", phase: "M1" },
      { label: "auditLog", href: "/audit-log", phase: "M1" },
    ],
  },
];

export const canOpen = (link: NavLink, permissions: string[]) => {
  const all = link.requiresAll
    ? link.requiresAll.every((permission) => permissions.includes(permission))
    : permissions.includes(`${link.label}.view`);
  const any =
    !link.requiresAny || link.requiresAny.some((permission) => permissions.includes(permission));
  return all && any;
};

export const inventoryLink: TopNavLink = {
  label: "inventory",
  href: "/inventory",
  icon: Boxes,
  permission: "inventory.view",
};

export function visibleNavGroups(permissions: string[]) {
  return navGroups
    .map((group) => ({
      ...group,
      links: group.links
        .filter(
          (link) =>
            canOpen(link, permissions) && link.label !== "dealers" && link.label !== "inventory",
        )
        .map((link) =>
          group.label === "factory" && link.label === "products"
            ? { ...link, title: "allItems" as const }
            : link,
        ),
    }))
    .filter((group) => group.links.length > 0);
}

export function isActivePath(pathname: string, href: string, typeParam?: string | null) {
  if (href === "/products?type=FINISHED_GOOD") {
    return pathname === "/products" && typeParam === "FINISHED_GOOD";
  }
  if (href === "/products") {
    return (
      (pathname === "/products" && typeParam !== "FINISHED_GOOD") ||
      pathname.startsWith("/products/")
    );
  }
  return href === "/" || href === "/platform"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

export function findNavLink(pathname: string) {
  return navGroups.flatMap((group) => group.links).find((link) => link.href === pathname);
}
