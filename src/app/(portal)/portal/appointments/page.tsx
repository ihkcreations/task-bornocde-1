import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { PortalAppointments } from "@/components/portal/portal-appointments";

export const metadata: Metadata = { title: "My appointments" };

export default async function PortalAppointmentsPage() {
  await requirePageUser(["PATIENT"]);
  return <PortalAppointments />;
}
