import { NextRequest, NextResponse } from "next/server";
import type { ZodType, ZodTypeDef } from "zod";
import { getClientIp, getSessionUser, toActor } from "./auth";
import { AppError, errorResponse } from "./errors";
import type { Actor } from "./types";
import type { Role } from "@/lib/constants";

/**
 * Same-origin enforcement for state-changing requests (defence-in-depth on top
 * of SameSite=Lax cookies). Non-browser clients that omit the Origin header
 * (curl, server-to-server, tests) are allowed through; browsers always send it
 * on cross-origin and same-origin POST/PATCH/PUT/DELETE fetches.
 */
function assertSameOrigin(req: NextRequest): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) return;

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw AppError.forbidden("Invalid request origin.");
  }

  const allowedHosts = new Set<string>();
  try {
    allowedHosts.add(new URL(req.url).host);
  } catch {
    // ignore malformed URL
  }
  const host = req.headers.get("host");
  if (host) allowedHosts.add(host);
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost) allowedHosts.add(forwardedHost);
  const appUrl = process.env.APP_URL;
  if (appUrl) {
    try {
      allowedHosts.add(new URL(appUrl).host);
    } catch {
      // ignore malformed APP_URL
    }
  }

  if (!allowedHosts.has(originHost)) {
    throw AppError.forbidden("Cross-origin request blocked.");
  }
}

export interface AuthedContext {
  user: NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;
  actor: Actor;
}

export interface RouteOptions {
  /** Roles allowed to call this endpoint. Omit to allow any authenticated user. */
  roles?: Role[];
}

/**
 * Wraps an authenticated API route: origin check, session lookup, role check
 * and uniform error handling.
 */
export async function handleRoute(
  req: NextRequest,
  options: RouteOptions,
  fn: (ctx: AuthedContext) => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    assertSameOrigin(req);
    const user = await getSessionUser();
    if (!user) throw AppError.unauthorized();
    if (options.roles && !options.roles.includes(user.role)) {
      throw AppError.forbidden();
    }
    const ip = await getClientIp(req);
    const actor = toActor(user, ip);
    return await fn({ user, actor });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Wraps a public API route (still applies the origin check for mutations). */
export async function handlePublicRoute(
  req: NextRequest,
  fn: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    assertSameOrigin(req);
    return await fn();
  } catch (error) {
    return errorResponse(error);
  }
}

/** Parses and validates a JSON request body with a Zod schema. */
export async function readJson<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw AppError.badRequest("Request body must be valid JSON.", "INVALID_JSON");
  }
  return schema.parse(raw);
}

/** Like readJson, but an empty body is treated as `{}` (for optional payloads). */
export async function readOptionalJson<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  let text = "";
  try {
    text = await req.text();
  } catch {
    text = "";
  }
  if (!text.trim()) return schema.parse({});
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw AppError.badRequest("Request body must be valid JSON.", "INVALID_JSON");
  }
  return schema.parse(raw);
}

/** Standard success envelope helper. */
export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}
