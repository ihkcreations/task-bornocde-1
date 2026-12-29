import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { parseInvoiceFilters } from "@/server/query";
import { listInvoices } from "@/server/services/billing";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN", "RECEPTIONIST", "PATIENT"] }, async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const page = Number(sp.get("page") ?? "1");
    const limit = Number(sp.get("limit") ?? "25");
    const result = await listInvoices(actor, {
      ...parseInvoiceFilters(req),
      page: Number.isFinite(page) ? page : 1,
      limit: Number.isFinite(limit) ? limit : 25,
    });
    return ok(result);
  });
}
