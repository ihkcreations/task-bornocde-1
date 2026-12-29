import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { updatePatientSchema } from "@/lib/schemas";
import { getPatient, updatePatient } from "@/server/services/patients";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, {}, async ({ actor }) => {
    const { id } = await ctx.params;
    const patient = await getPatient(actor, id);
    return ok({ patient });
  });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, updatePatientSchema);
    const patient = await updatePatient(actor, id, input);
    return ok({ patient });
  });
}
