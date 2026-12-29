import { NextRequest } from "next/server";
import { getClientIp, createSession, homeForRole, setSessionCookie } from "@/server/auth";
import { handlePublicRoute, ok, readJson } from "@/server/http";
import { loginSchema } from "@/lib/schemas";
import { loginWithPassword } from "@/server/services/accounts";

export async function POST(req: NextRequest) {
  return handlePublicRoute(req, async () => {
    const input = await readJson(req, loginSchema);
    const ip = await getClientIp(req);
    const userAgent = req.headers.get("user-agent");
    const user = await loginWithPassword(input, { ip, userAgent });
    const session = await createSession(user.id, { ip, userAgent });
    await setSessionCookie(session.token, session.expiresAt);
    return ok({ user, redirectTo: homeForRole(user.role) });
  });
}
