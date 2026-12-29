import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { deleteScheduleOverride } from "@/server/services/schedules";

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["DOCTOR", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    await deleteScheduleOverride(actor, id);
    return ok({ success: true });
  });
}
