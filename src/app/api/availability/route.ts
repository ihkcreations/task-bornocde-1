import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { AppError } from "@/server/errors";
import { isValidDateString } from "@/lib/format";
import { getAvailability } from "@/server/services/appointments";

export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async () => {
    const sp = req.nextUrl.searchParams;
    const doctorId = sp.get("doctorId") ?? "";
    const date = sp.get("date") ?? "";
    if (!doctorId) throw AppError.badRequest("Select a doctor.", "DOCTOR_REQUIRED");
    if (!isValidDateString(date)) throw AppError.unprocessable("Select a valid date.", "INVALID_DATE");
    const availability = await getAvailability(doctorId, date);
    return ok(availability);
  });
}
