import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

/**
 * Application error with an HTTP status, a stable machine-readable code and a
 * user-safe message. Anything thrown that is not an AppError is treated as an
 * unexpected failure and never leaks internals to the client.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message: string, code = "BAD_REQUEST", details?: unknown) {
    return new AppError(400, code, message, details);
  }

  static unauthorized(message = "Please sign in to continue.") {
    return new AppError(401, "UNAUTHENTICATED", message);
  }

  static forbidden(message = "You do not have permission to perform this action.") {
    return new AppError(403, "FORBIDDEN", message);
  }

  static notFound(what = "record") {
    return new AppError(404, "NOT_FOUND", `The requested ${what} could not be found.`);
  }

  static conflict(message: string, code = "CONFLICT", details?: unknown) {
    return new AppError(409, code, message, details);
  }

  static unprocessable(message: string, code = "UNPROCESSABLE", details?: unknown) {
    return new AppError(422, code, message, details);
  }
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      },
      { status: error.status },
    );
  }

  if (error instanceof ZodError) {
    const issues = error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    const first = issues[0];
    const message = first ? (first.path ? `${prettyField(first.path)}: ${first.message}` : first.message) : "Invalid request.";
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message, details: { issues } } },
      { status: 422 },
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const target = Array.isArray(error.meta?.target) ? (error.meta?.target as string[]).join(", ") : String(error.meta?.target ?? "");
      return NextResponse.json(
        {
          error: {
            code: "DUPLICATE_RECORD",
            message: /slot|token/i.test(target)
              ? "That time slot was just booked by someone else. Please choose another slot."
              : "A record with these details already exists.",
            details: { target },
          },
        },
        { status: 409 },
      );
    }
    if (error.code === "P2025") {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "The requested record no longer exists." } },
        { status: 404 },
      );
    }
    if (error.code === "P2003") {
      return NextResponse.json(
        { error: { code: "REFERENCE_CONFLICT", message: "This record is referenced by other data and cannot be changed." } },
        { status: 409 },
      );
    }
    if (error.code === "P2034") {
      return NextResponse.json(
        { error: { code: "CONCURRENT_UPDATE", message: "The record was modified by another request at the same time. Please try again." } },
        { status: 409 },
      );
    }
  }

  console.error("[api] Unhandled error:", error);
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message: "Something went wrong on our side. Please try again." } },
    { status: 500 },
  );
}

function prettyField(path: string): string {
  const last = path.split(".").pop() ?? path;
  return last
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/\bId\b/g, "ID")
    .trim();
}
