import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { getDashboard } from "@/server/services/dashboard";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN", "RECEPTIONIST"] }, async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const data = await getDashboard(actor, {
      branchId: sp.get("branchId") || null,
      rangeDays: sp.get("range") === "30" ? 30 : 7,
    });
    return ok(data);
  });
}
