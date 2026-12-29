import { NextRequest } from "next/server";
import { createSession, getClientIp, setSessionCookie } from "@/server/auth";
import { handlePublicRoute, ok, readJson } from "@/server/http";
import { registerSchema } from "@/lib/schemas";
import { registerPatientAccount } from "@/server/services/patients";
import type { SessionUser } from "@/lib/constants";

export async function POST(req: NextRequest) {
  return handlePublicRoute(req, async () => {
    const input = await readJson(req, registerSchema);
    const result = await registerPatientAccount(input);
    const ip = await getClientIp(req);
    const userAgent = req.headers.get("user-agent");
    const session = await createSession(result.userId, { ip, userAgent });
    await setSessionCookie(session.token, session.expiresAt);

    const user: SessionUser = {
      id: result.userId,
      email: result.email,
      fullName: result.fullName,
      role: "PATIENT",
      branchId: null,
      branchName: null,
      doctorId: null,
      patientId: result.patientId,
    };
    return ok({ user, linkedExistingRecord: result.linked, redirectTo: "/portal" }, 201);
  });
}
