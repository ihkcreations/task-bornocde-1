import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { updateUserSchema } from "@/lib/schemas";
import { listStaff, updateStaff } from "@/server/services/accounts";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, updateUserSchema);
    await updateStaff(actor, id, input);
    const staff = await listStaff(actor);
    return ok({ member: staff.find((s) => s.id === id) ?? null });
  });
}
