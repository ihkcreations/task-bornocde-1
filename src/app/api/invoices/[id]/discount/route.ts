import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { discountSchema } from "@/lib/schemas";
import { applyDiscountToInvoice } from "@/server/services/billing";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, discountSchema);
    const invoice = await applyDiscountToInvoice(actor, id, input);
    return ok({ invoice });
  });
}
