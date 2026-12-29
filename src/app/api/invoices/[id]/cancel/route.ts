import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { cancelInvoiceSchema } from "@/lib/schemas";
import { cancelInvoice } from "@/server/services/billing";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, cancelInvoiceSchema);
    const invoice = await cancelInvoice(actor, id, input);
    return ok({ invoice });
  });
}
