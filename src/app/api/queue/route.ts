import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { AppError } from "@/server/errors";
import { isValidDateString } from "@/lib/format";
import { getPublicQueue, getStaffQueue } from "@/server/services/appointments";

/**
 * Queue snapshot.
 * - default (staff view): full details incl. patient names, for staff roles
 * - ?public=1: token-only view for patients / waiting-room screens
 */
export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const doctorId = sp.get("doctorId") ?? "";
    const date = sp.get("date") || undefined;
    if (!doctorId) throw AppError.badRequest("Select a doctor.", "DOCTOR_REQUIRED");
    if (date && !isValidDateString(date)) throw AppError.unprocessable("Select a valid date.", "INVALID_DATE");

    if (sp.get("public") === "1") {
      const data = await getPublicQueue(actor, { doctorId, date });
      return ok(data);
    }
    const data = await getStaffQueue(actor, { doctorId, date });
    return ok(data);
  });
}
