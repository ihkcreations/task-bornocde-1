import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { OpsDashboard } from "@/components/dashboard/ops-dashboard";
import { DoctorHome } from "@/components/dashboard/doctor-home";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requirePageUser();
  if (user.role === "ADMIN" || user.role === "RECEPTIONIST") return <OpsDashboard />;
  if (user.role === "DOCTOR") return <DoctorHome />;
  redirect("/lab");
}
