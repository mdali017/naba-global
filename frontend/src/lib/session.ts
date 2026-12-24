import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { apiUrl } from "./api-url";

export type Session = {
  /** Runs the platform and belongs to no company. */
  platform: boolean;
  user: { id: string; name: string; email: string };
  company: { id: string; name: string; logoId: string | null };
  role: { name: string; key: string | null };
  permissions: string[];
  /** Sees only their own dealers, with the orders and payments of those. */
  assignedOnly: boolean;
  /** After the last paid day: some days of grace, then the records can only be read. */
  access: "full" | "grace" | "readOnly";
  paidUntil: string | null;
  /** A platform admin who looks at this company with its permission. */
  isSupport: boolean;
};

/** Who is signed in, asked once per page request. */
export const getSession = cache(async (): Promise<Session | null> => {
  const cookie = (await headers()).get("cookie") ?? "";
  const response = await fetch(`${apiUrl()}/api/v1/auth/me`, {
    headers: { cookie },
    cache: "no-store",
  });

  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Session check failed with status ${response.status}`);
  return (await response.json()).data;
});

/** For the pages of a company. */
export async function requireSession() {
  const session = (await getSession()) ?? redirect("/login");
  return session.platform ? redirect("/platform") : session;
}

/** For the pages of the platform. */
export async function requirePlatformSession() {
  const session = (await getSession()) ?? redirect("/login");
  return session.platform ? session : redirect("/");
}
