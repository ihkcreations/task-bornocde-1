import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { completeAppointmentSchema } from "@/lib/schemas";
import { completeConsultation } from "@/server/services/appointments";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["DOCTOR", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, completeAppointmentSchema);
    const result = await completeConsultation(actor, id, input);
    return ok(result);
  });
}
