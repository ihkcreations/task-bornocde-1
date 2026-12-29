import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { bookAppointmentSchema } from "@/lib/schemas";
import { AppError } from "@/server/errors";
import { bookAppointment, listAppointments } from "@/server/services/appointments";
import { APPOINTMENT_STATUSES, type AppointmentStatus } from "@/lib/constants";
import { isValidDateString } from "@/lib/format";

function parseStatuses(value: string | null): AppointmentStatus[] | null {
  if (!value) return null;
  const list = value
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s): s is AppointmentStatus => (APPOINTMENT_STATUSES as readonly string[]).includes(s));
  return list.length > 0 ? list : null;
}

export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const date = sp.get("date");
    const from = sp.get("from");
    const to = sp.get("to");
    if (date && !isValidDateString(date)) throw AppError.unprocessable("Enter a valid date filter (YYYY-MM-DD).", "INVALID_DATE");
    if (from && !isValidDateString(from)) throw AppError.unprocessable("Enter a valid start date (YYYY-MM-DD).", "INVALID_DATE");
    if (to && !isValidDateString(to)) throw AppError.unprocessable("Enter a valid end date (YYYY-MM-DD).", "INVALID_DATE");
    const limitRaw = Number(sp.get("limit") ?? "200");
    const result = await listAppointments(actor, {
      date: date || null,
      from: from || null,
      to: to || null,
      doctorId: sp.get("doctorId") || null,
      branchId: sp.get("branchId") || null,
      patientId: sp.get("patientId") || null,
      statuses: parseStatuses(sp.get("status")),
      limit: Number.isFinite(limitRaw) ? limitRaw : 200,
    });
    return ok(result);
  });
}

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["PATIENT", "RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, bookAppointmentSchema);
    const appointment = await bookAppointment(actor, input);
    return ok({ appointment }, 201);
  });
}
