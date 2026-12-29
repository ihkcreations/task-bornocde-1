import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { getLabOrder } from "@/server/services/lab";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, {}, async ({ actor }) => {
    const { id } = await ctx.params;
    const order = await getLabOrder(actor, id);
    return ok({ order });
  });
}
