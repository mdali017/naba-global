import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { apiUrl } from "./api-url";

export type Session = {
  user: { id: string; name: string; email: string };
  company: { id: string; name: string };
  role: { name: string; key: string | null };
  permissions: string[];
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

export async function requireSession() {
  return (await getSession()) ?? redirect("/login");
}
