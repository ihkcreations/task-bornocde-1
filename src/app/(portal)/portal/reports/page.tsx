import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { PortalReports } from "@/components/portal/portal-reports";

export const metadata: Metadata = { title: "My reports" };

export default async function PortalReportsPage() {
  await requirePageUser(["PATIENT"]);
  return <PortalReports />;
}
