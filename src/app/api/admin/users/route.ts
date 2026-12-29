import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { createUserSchema } from "@/lib/schemas";
import { createStaff, listStaff } from "@/server/services/accounts";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const staff = await listStaff(actor);
    return ok({ staff });
  });
}

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, createUserSchema);
    const member = await createStaff(actor, input);
    return ok({ member }, 201);
  });
}
