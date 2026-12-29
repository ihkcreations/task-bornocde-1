import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";

export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async ({ user }) => ok({ user }));
}
