import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { updateScheduleSchema } from "@/lib/schemas";
import { deleteSchedule, updateSchedule } from "@/server/services/schedules";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, updateScheduleSchema);
    const schedule = await updateSchedule(actor, id, input);
    return ok({ schedule });
  });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    await deleteSchedule(actor, id);
    return ok({ success: true });
  });
}
