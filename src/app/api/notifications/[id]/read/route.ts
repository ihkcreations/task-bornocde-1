import { NextRequest } from "next/server";
import { handleRoute, ok } from "@/server/http";
import { prisma } from "@/server/db";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handleRoute(req, {}, async ({ user }) => {
    const { id } = await ctx.params;
    // updateMany scopes the write to the current user's own notifications.
    const result = await prisma.notification.updateMany({
      where: { id, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    const unreadCount = await prisma.notification.count({ where: { userId: user.id, readAt: null } });
    return ok({ success: true, updated: result.count, unreadCount });
  });
}
