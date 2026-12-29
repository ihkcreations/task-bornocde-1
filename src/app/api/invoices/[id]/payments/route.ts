import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { paymentSchema } from "@/lib/schemas";
import { recordPayment } from "@/server/services/billing";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, paymentSchema);
    const invoice = await recordPayment(actor, id, input);
    return ok({ invoice }, 201);
  });
}
