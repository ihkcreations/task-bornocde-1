import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { listDoctors } from "@/server/services/doctors";

export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async ({ actor }) => {
    const includeInactive = actor.role === "ADMIN" && req.nextUrl.searchParams.get("all") === "1";
    const doctors = await listDoctors({ includeInactive });
    return ok({ doctors });
  });
}
