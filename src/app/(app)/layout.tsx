import { requirePageUser } from "@/server/auth";
import { STAFF_ROLES } from "@/lib/constants";
import { SessionProvider } from "@/components/session-context";
import { AppShell } from "@/components/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser(STAFF_ROLES);
  return (
    <SessionProvider user={user}>
      <AppShell user={user}>{children}</AppShell>
    </SessionProvider>
  );
}
