import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { AdminUsers } from "@/components/admin/admin-users";

export const metadata: Metadata = { title: "Staff accounts" };

export default async function AdminUsersPage() {
  await requirePageUser(["ADMIN"]);
  return <AdminUsers />;
}
