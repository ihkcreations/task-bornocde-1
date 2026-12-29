import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { STAFF_ROLES } from "@/lib/constants";
import { LabWorklist } from "@/components/lab-worklist";

export const metadata: Metadata = { title: "Diagnostics" };

export default async function LabPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; new?: string; patientId?: string }>;
}) {
  await requirePageUser(STAFF_ROLES);
  const sp = await searchParams;
  return (
    <LabWorklist
      initialStatus={typeof sp.status === "string" ? sp.status : undefined}
      initialQuery={typeof sp.q === "string" ? sp.q : undefined}
      initialNew={sp.new === "1"}
      initialPatientId={typeof sp.patientId === "string" ? sp.patientId : undefined}
    />
  );
}
