import { NextRequest } from "next/server";
import { handleRoute, ok, readJson } from "@/server/http";
import { createLabOrderSchema } from "@/lib/schemas";
import { createLabOrder, listLabOrders } from "@/server/services/lab";
import { LAB_ORDER_STATUSES, type LabOrderStatus } from "@/lib/constants";

function parseStatuses(value: string | null): LabOrderStatus[] | null {
  if (!value) return null;
  const list = value
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s): s is LabOrderStatus => (LAB_ORDER_STATUSES as readonly string[]).includes(s));
  return list.length > 0 ? list : null;
}

export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const limitRaw = Number(sp.get("limit") ?? "120");
    const result = await listLabOrders(actor, {
      statuses: parseStatuses(sp.get("status")),
      branchId: sp.get("branchId") || null,
      q: sp.get("q") || null,
      limit: Number.isFinite(limitRaw) ? limitRaw : 120,
    });
    return ok(result);
  });
}

export async function POST(req: NextRequest) {
  return handleRoute(req, { roles: ["DOCTOR", "RECEPTIONIST", "ADMIN"] }, async ({ actor }) => {
    const input = await readJson(req, createLabOrderSchema);
    const order = await createLabOrder(actor, input);
    return ok({ order }, 201);
  });
}
