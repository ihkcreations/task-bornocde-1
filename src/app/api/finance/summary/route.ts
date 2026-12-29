import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { parseOptionalDateParam } from "@/server/query";
import { getFinanceSummary } from "@/server/services/billing";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN", "RECEPTIONIST"] }, async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const summary = await getFinanceSummary(actor, {
      branchId: sp.get("branchId") || null,
      from: parseOptionalDateParam(sp.get("from"), "start date"),
      to: parseOptionalDateParam(sp.get("to"), "end date"),
    });
    return ok(summary);
  });
}
