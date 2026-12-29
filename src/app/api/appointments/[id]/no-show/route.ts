import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRoute, ok, readOptionalJson } from "@/server/http";
import { markNoShow } from "@/server/services/appointments";

const schema = z.object({
  note: z.string().trim().max(300).optional(),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, { roles: ["RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const { id } = await ctx.params;
    const input = await readOptionalJson(req, schema);
    const result = await markNoShow(actor, id, input.note ?? null);
    return ok(result);
  });
}
