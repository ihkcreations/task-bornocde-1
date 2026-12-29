import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { createBranchSchema } from "@/lib/schemas";
import { createBranch, listBranches } from "@/server/services/accounts";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN"] }, async () => {
    const branches = await listBranches({ includeInactive: true });
    return ok({ branches });
  });
}

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, createBranchSchema);
    const branch = await createBranch(actor, input);
    return ok({ branch }, 201);
  });
}
