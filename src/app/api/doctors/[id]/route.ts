import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { updateDoctorSchema } from "@/lib/schemas";
import { getDoctorProfile, updateDoctorProfile } from "@/server/services/doctors";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, {}, async () => {
    const { id } = await ctx.params;
    const doctor = await getDoctorProfile(id);
    return ok({ doctor });
  });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readJson(req, updateDoctorSchema);
    const doctor = await updateDoctorProfile(actor, id, input);
    return ok({ doctor });
  });
}
