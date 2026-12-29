import { NextResponse } from "next/server";
import { openApiDocument } from "@/server/openapi";

export const dynamic = "force-static";

/** Public OpenAPI 3.0 document consumed by Swagger UI at /docs. */
export function GET() {
  return NextResponse.json(openApiDocument);
}
