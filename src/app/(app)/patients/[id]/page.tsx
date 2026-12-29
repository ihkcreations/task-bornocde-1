import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { STAFF_ROLES } from "@/lib/constants";
import { PatientProfile } from "@/components/patient-profile";

export const metadata: Metadata = { title: "Patient record" };

export default async function PatientPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser(STAFF_ROLES);
  const { id } = await params;
  return <PatientProfile id={id} />;
}
