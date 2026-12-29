import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { rescheduleAppointmentSchema } from "@/lib/schemas";
import { rescheduleAppointment } from "@/server/services/appointments";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["PATIENT", "RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, rescheduleAppointmentSchema);
    const appointment = await rescheduleAppointment(actor, id, input);
    return ok({ appointment });
  });
}
