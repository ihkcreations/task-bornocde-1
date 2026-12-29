import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { AdminBranches } from "@/components/admin/admin-branches";

export const metadata: Metadata = { title: "Branches" };

export default async function AdminBranchesPage() {
  await requirePageUser(["ADMIN"]);
  return <AdminBranches />;
}
