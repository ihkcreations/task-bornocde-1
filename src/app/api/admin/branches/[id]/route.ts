import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { updateBranchSchema } from "@/lib/schemas";
import { updateBranch } from "@/server/services/accounts";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, updateBranchSchema);
    const branch = await updateBranch(actor, id, input);
    return ok({ branch });
  });
}
