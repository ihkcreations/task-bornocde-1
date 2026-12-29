import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { getInvoice } from "@/server/services/billing";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["ADMIN", "RECEPTIONIST", "PATIENT"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const invoice = await getInvoice(actor, id);
    return ok({ invoice });
  });
}
