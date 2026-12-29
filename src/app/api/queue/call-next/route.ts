import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { callNextSchema } from "@/lib/schemas";
import { callNextPatient } from "@/server/services/appointments";

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["DOCTOR", "RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, callNextSchema);
    const started = await callNextPatient(actor, input);
    return ok(started);
  });
}
