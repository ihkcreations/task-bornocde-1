import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { QueueBoard } from "@/components/queue-board";

export const metadata: Metadata = { title: "Live queue" };

export default async function QueuePage({ searchParams }: { searchParams: Promise<{ doctorId?: string }> }) {
  await requirePageUser(["ADMIN", "RECEPTIONIST", "DOCTOR"]);
  const sp = await searchParams;
  return <QueueBoard initialDoctorId={typeof sp.doctorId === "string" ? sp.doctorId : undefined} />;
}
