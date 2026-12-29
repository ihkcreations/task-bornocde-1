import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { isValidDateString } from "@/lib/format";
import { AppointmentsBoard } from "@/components/appointments-board";

export const metadata: Metadata = { title: "Appointments" };

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; status?: string; doctorId?: string }>;
}) {
  await requirePageUser(["ADMIN", "RECEPTIONIST", "DOCTOR"]);
  const sp = await searchParams;
  const date = typeof sp.date === "string" && isValidDateString(sp.date) ? sp.date : undefined;
  const status = typeof sp.status === "string" ? sp.status : undefined;
  const doctorId = typeof sp.doctorId === "string" ? sp.doctorId : undefined;
  return <AppointmentsBoard initialDate={date} initialStatus={status} initialDoctorId={doctorId} />;
}
