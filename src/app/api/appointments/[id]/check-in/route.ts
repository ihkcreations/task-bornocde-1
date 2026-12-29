import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { checkInAppointment } from "@/server/services/appointments";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const result = await checkInAppointment(actor, id);
    return ok(result);
  });
}
