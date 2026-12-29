import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { PortalHome } from "@/components/portal/portal-home";

export const metadata: Metadata = { title: "Overview" };

export default async function PortalPage() {
  await requirePageUser(["PATIENT"]);
  return <PortalHome />;
}
