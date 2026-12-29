import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { InvoiceDetailView } from "@/components/invoice-detail";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser(["ADMIN", "RECEPTIONIST"]);
  const { id } = await params;
  return <InvoiceDetailView id={id} />;
}
