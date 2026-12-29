import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { STAFF_ROLES } from "@/lib/constants";
import { PatientsList } from "@/components/patients-list";

export const metadata: Metadata = { title: "Patients" };

export default async function PatientsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  await requirePageUser(STAFF_ROLES);
  const sp = await searchParams;
  return <PatientsList initialNew={sp.new === "1"} />;
}
