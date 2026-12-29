import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { getAppointment } from "@/server/services/appointments";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, {}, async ({ actor }) => {
    const { id } = await ctx.params;
    const appointment = await getAppointment(actor, id);
    return ok({ appointment });
  });
}
