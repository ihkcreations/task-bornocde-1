import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { prisma } from "@/server/db";

export async function POST(req: NextRequest) {
  return handleRoute(req, {}, async ({ user }) => {
    const result = await prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return ok({ success: true, updated: result.count, unreadCount: 0 });
  });
}
