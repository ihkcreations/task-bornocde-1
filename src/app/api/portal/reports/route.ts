import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { listOwnReports } from "@/server/services/lab";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["PATIENT"] }, async ({ actor }) => {
    const result = await listOwnReports(actor);
    return ok(result);
  });
}
