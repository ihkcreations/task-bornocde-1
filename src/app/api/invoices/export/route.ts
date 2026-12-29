import { NextRequest } from "next/server";
import { handleRoute } from "@/server/http";
import { parseInvoiceFilters } from "@/server/query";
import { exportInvoicesCsv } from "@/server/services/billing";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN", "RECEPTIONIST"] }, async ({ actor }) => {
    const csv = await exportInvoicesCsv(actor, parseInvoiceFilters(req));
    const filename = `mediflow-invoices-${new Date().toISOString().slice(0, 10)}.csv`;
    return new Response(`\uFEFF${csv}`, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
