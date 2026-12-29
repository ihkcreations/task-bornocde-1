import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { PortalInvoices } from "@/components/portal/portal-invoices";

export const metadata: Metadata = { title: "My bills" };

export default async function PortalInvoicesPage() {
  await requirePageUser(["PATIENT"]);
  return <PortalInvoices />;
}
