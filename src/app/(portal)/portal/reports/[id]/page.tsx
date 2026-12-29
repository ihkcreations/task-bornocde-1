import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { PortalReportView } from "@/components/portal/portal-reports";

export const metadata: Metadata = { title: "Lab report" };

export default async function PortalReportPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser(["PATIENT"]);
  const { id } = await params;
  return <PortalReportView id={id} />;
}
