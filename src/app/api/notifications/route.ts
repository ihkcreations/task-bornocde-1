import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { prisma } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handleRoute(req, {}, async ({ user }) => {
    const unreadOnly = req.nextUrl.searchParams.get("unread") === "1";
    const [items, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: user.id, ...(unreadOnly ? { readAt: null } : {}) },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    ]);
    return ok({ items, unreadCount });
  });
}
