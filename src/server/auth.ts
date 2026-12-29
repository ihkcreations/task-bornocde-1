import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./db";
import type { Role, SessionUser } from "@/lib/constants";
import type { Actor } from "./types";

export { hashPassword, passwordPolicyError, verifyPassword } from "./password";

export const SESSION_COOKIE = "mediflow_session";
export const SESSION_TTL_DAYS = 7;

// ---------------------------------------------------------------------------
// Sessions (opaque random tokens; only a SHA-256 hash is stored in the DB)
// ---------------------------------------------------------------------------

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export async function createSession(userId: string, meta: RequestMeta = {}) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      tokenHash: hashSessionToken(token),
      userId,
      expiresAt,
      ipAddress: meta.ip ?? null,
      userAgent: meta.userAgent ? meta.userAgent.slice(0, 250) : null,
    },
  });
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/** Revokes the current request's session (if any). */
export async function destroyCurrentSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
  }
  await clearSessionCookie();
}

// ---------------------------------------------------------------------------
// Current user resolution
// ---------------------------------------------------------------------------

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: {
      user: {
        include: {
          branch: { select: { id: true, name: true } },
          doctorProfile: { select: { id: true } },
          patient: { select: { id: true } },
        },
      },
    },
  });

  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    // Expired session: clean it up lazily.
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  const { user } = session;
  if (!user.isActive) return null;

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role as Role,
    branchId: user.branchId,
    branchName: user.branch?.name ?? null,
    doctorId: user.doctorProfile?.id ?? null,
    patientId: user.patient?.id ?? null,
  };
});

export function homeForRole(role: Role): string {
  if (role === "PATIENT") return "/portal";
  if (role === "LAB_TECHNICIAN" || role === "PATHOLOGIST") return "/lab";
  return "/dashboard";
}

/** Guard for server components / layouts. Redirects unauthenticated or unauthorised users. */
export async function requirePageUser(allowed?: Role[]): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (allowed && !allowed.includes(user.role)) redirect(homeForRole(user.role));
  return user;
}

export function toActor(user: SessionUser, ip?: string | null): Actor {
  return {
    id: user.id,
    role: user.role,
    fullName: user.fullName,
    branchId: user.branchId,
    doctorId: user.doctorId,
    patientId: user.patientId,
    ip: ip ?? null,
  };
}

export async function getClientIp(req: Request): Promise<string | null> {
  const h = await headers().catch(() => null);
  const fromHeaders =
    h?.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h?.get("x-real-ip")?.trim() ||
    null;
  if (fromHeaders) return fromHeaders;
  const h2 = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || null;
  return h2;
}
