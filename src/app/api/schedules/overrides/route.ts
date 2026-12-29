import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { scheduleOverrideSchema } from "@/lib/schemas";
import { createScheduleOverride } from "@/server/services/schedules";

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["DOCTOR", "ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, scheduleOverrideSchema);
    const result = await createScheduleOverride(actor, input);
    return ok(result, 201);
  });
}
