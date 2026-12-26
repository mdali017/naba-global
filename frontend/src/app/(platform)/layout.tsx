import { AppShell } from "@/components/layout/app-shell";
import { getPreferences } from "@/lib/preferences-server";
import { requirePlatformSession } from "@/lib/session";
import { SessionProvider } from "@/lib/session-context";

export default async function PlatformLayout({ children, modal }: LayoutProps<"/">) {
  const session = await requirePlatformSession();
  const { sidebarCollapsed, theme } = await getPreferences();

  return (
    <SessionProvider session={session}>
      <AppShell initialCollapsed={sidebarCollapsed} initialTheme={theme}>
        {children}
        {modal}
      </AppShell>
    </SessionProvider>
  );
}
