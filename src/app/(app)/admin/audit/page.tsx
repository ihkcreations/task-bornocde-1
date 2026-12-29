import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { AdminAudit } from "@/components/admin/admin-audit";

export const metadata: Metadata = { title: "Audit trail" };

export default async function AdminAuditPage() {
  await requirePageUser(["ADMIN"]);
  return <AdminAudit />;
}
