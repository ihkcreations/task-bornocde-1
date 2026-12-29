import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { createScheduleSchema } from "@/lib/schemas";
import { AppError } from "@/server/errors";
import { createSchedule, getScheduleOverview } from "@/server/services/schedules";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN", "DOCTOR"] }, async ({ actor }) => {
    const requested = req.nextUrl.searchParams.get("doctorId");
    const doctorId = requested || actor.doctorId || "";
    if (!doctorId) throw AppError.badRequest("Select a doctor to view their schedule.", "DOCTOR_REQUIRED");
    if (actor.role === "DOCTOR" && actor.doctorId !== doctorId) {
      throw AppError.forbidden("Doctors can only view their own schedule.");
    }
    const overview = await getScheduleOverview(doctorId);
    return ok(overview);
  });
}

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, createScheduleSchema);
    const schedule = await createSchedule(actor, input);
    return ok({ schedule }, 201);
  });
}
