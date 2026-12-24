import { AppShell } from "@/components/layout/app-shell";
import { getPreferences } from "@/lib/preferences-server";
import { requireSession } from "@/lib/session";
import { SessionProvider } from "@/lib/session-context";

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  const session = await requireSession();
  const { sidebarCollapsed, theme } = await getPreferences();

  return (
    <SessionProvider session={session}>
      <AppShell initialCollapsed={sidebarCollapsed} initialTheme={theme}>
        {children}
      </AppShell>
    </SessionProvider>
  );
}
