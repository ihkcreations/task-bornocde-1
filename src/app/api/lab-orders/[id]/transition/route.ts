import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { labTransitionSchema } from "@/lib/schemas";
import { transitionLabOrder } from "@/server/services/lab";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["LAB_TECHNICIAN", "PATHOLOGIST", "RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, labTransitionSchema);
    const order = await transitionLabOrder(actor, id, input);
    return ok({ order });
  });
}
