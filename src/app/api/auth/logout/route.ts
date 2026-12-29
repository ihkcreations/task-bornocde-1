import { NextRequest } from "next/server";
import { destroyCurrentSession } from "@/server/auth";
import { handlePublicRoute, ok } from "@/server/http";

export async function POST(req: NextRequest) {
  return handlePublicRoute(req, async () => {
    await destroyCurrentSession();
    return ok({ success: true });
  });
}
