import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { getOwnReport } from "@/server/services/lab";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["PATIENT"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const order = await getOwnReport(actor, id);
    return ok({ order });
  });
}
