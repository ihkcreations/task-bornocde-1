import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { AdminLabTests } from "@/components/admin/admin-lab-tests";

export const metadata: Metadata = { title: "Lab catalogue" };

export default async function AdminLabTestsPage() {
  await requirePageUser(["ADMIN"]);
  return <AdminLabTests />;
}
