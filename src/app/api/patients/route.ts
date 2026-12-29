import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { createPatientSchema } from "@/lib/schemas";
import { createPatient, listPatients } from "@/server/services/patients";

export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const page = Number(sp.get("page") ?? "1");
    const limit = Number(sp.get("limit") ?? "15");
    const result = await listPatients(actor, {
      q: sp.get("q") ?? undefined,
      page: Number.isFinite(page) ? page : 1,
      limit: Number.isFinite(limit) ? limit : 15,
    });
    return ok(result);
  });
}

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, createPatientSchema);
    const patient = await createPatient(actor, input);
    return ok({ patient }, 201);
  });
}
