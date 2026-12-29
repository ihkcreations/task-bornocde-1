import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { createLabTestSchema } from "@/lib/schemas";
import { createLabTest, listLabTests } from "@/server/services/lab";

export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async ({ actor }) => {
    const includeInactive = actor.role === "ADMIN" && req.nextUrl.searchParams.get("all") === "1";
    const tests = await listLabTests({ includeInactive });
    return ok({ tests });
  });
}

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, createLabTestSchema);
    const test = await createLabTest(actor, input);
    return ok({ test }, 201);
  });
}
