import { requirePageUser } from "@/server/auth";
import { SessionProvider } from "@/components/session-context";
import { PortalShell } from "@/components/portal-shell";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser(["PATIENT"]);
  return (
    <SessionProvider user={user}>
      <PortalShell user={user}>{children}</PortalShell>
    </SessionProvider>
  );
}
