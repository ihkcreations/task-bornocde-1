import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { STAFF_ROLES } from "@/lib/constants";
import { LabOrderDetailView } from "@/components/lab-order-detail";

export const metadata: Metadata = { title: "Lab order" };

export default async function LabOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser(STAFF_ROLES);
  const { id } = await params;
  return <LabOrderDetailView id={id} />;
}
