import { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { handleRoute, ok } from "@/server/http";
import { prisma } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handleRoute(req, { roles: ["ADMIN"] }, async () => {
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? "1") || 1);
    const limit = Math.min(100, Math.max(1, Number(sp.get("limit") ?? "30") || 30));
    const entityType = sp.get("entityType") || undefined;
    const action = sp.get("action") || undefined;
    const actorId = sp.get("actorId") || undefined;
    const branchId = sp.get("branchId") || undefined;
    const q = sp.get("q")?.trim() || undefined;

    const where: Prisma.AuditLogWhereInput = {
      ...(entityType ? { entityType } : {}),
      ...(action ? { action } : {}),
      ...(actorId ? { actorId } : {}),
      ...(branchId ? { branchId } : {}),
      ...(q
        ? {
            OR: [
              { summary: { contains: q, mode: "insensitive" } },
              { actorName: { contains: q, mode: "insensitive" } },
              { reason: { contains: q, mode: "insensitive" } },
              { entityId: q },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: { branch: { select: { name: true } } },
      }),
    ]);

    return ok({
      items: items.map((log) => ({
        id: log.id,
        actorId: log.actorId,
        actorName: log.actorName,
        actorRole: log.actorRole,
        branchId: log.branchId,
        branchName: log.branch?.name ?? null,
        entityType: log.entityType,
        entityId: log.entityId,
        action: log.action,
        summary: log.summary,
        diff: log.diff,
        reason: log.reason,
        ipAddress: log.ipAddress,
        createdAt: log.createdAt,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  });
}
