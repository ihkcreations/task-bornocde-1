import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { SchedulesPage } from "@/components/schedules-page";

export const metadata: Metadata = { title: "Schedules" };

export default async function SchedulesRoute({ searchParams }: { searchParams: Promise<{ doctorId?: string }> }) {
  await requirePageUser(["ADMIN", "DOCTOR"]);
  const sp = await searchParams;
  return <SchedulesPage initialDoctorId={typeof sp.doctorId === "string" ? sp.doctorId : undefined} />;
}
