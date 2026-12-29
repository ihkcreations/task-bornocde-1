import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { updateLabTestSchema } from "@/lib/schemas";
import { updateLabTest } from "@/server/services/lab";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, updateLabTestSchema);
    const test = await updateLabTest(actor, id, input);
    return ok({ test });
  });
}
