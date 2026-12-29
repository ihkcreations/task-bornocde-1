import { NextRequest } from "next/server";
import { handlePublicRoute, ok } from "@/server/http";
import { listBranches } from "@/server/services/accounts";

/** Public list of active branches (used by the registration form and headers). */
export async function GET(req: NextRequest) {
  return handlePublicRoute(req, async () => {
    const branches = await listBranches({ includeInactive: false });
    return ok({ branches });
  });
}
