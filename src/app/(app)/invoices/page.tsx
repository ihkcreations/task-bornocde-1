import type { Metadata } from "next";
import { requirePageUser } from "@/server/auth";
import { FinancePage } from "@/components/finance-page";

export const metadata: Metadata = { title: "Billing & finance" };

export default async function InvoicesPage() {
  await requirePageUser(["ADMIN", "RECEPTIONIST"]);
  return <FinancePage />;
}
