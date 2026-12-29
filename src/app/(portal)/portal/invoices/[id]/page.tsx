import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { InvoiceDetailView } from "@/components/invoice-detail";

export const metadata: Metadata = { title: "Invoice" };

export default async function PortalInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser(["PATIENT"]);
  const { id } = await params;
  return <InvoiceDetailView id={id} portal />;
}
