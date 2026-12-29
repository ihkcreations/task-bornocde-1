import { NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { prisma } from "@/server/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const POLL_MS = 3000;
const HEARTBEAT_MS = 15_000;
const STREAM_LIFETIME_MS = 50_000;

/**
 * Lightweight SSE signal for the notification bell: pushes the unread count and
 * newest notification id whenever they change. No notification content is sent
 * over this channel — the bell fetches /api/notifications when signalled.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return Response.json({ error: { code: "UNAUTHENTICATED", message: "Please sign in to continue." } }, { status: 401 });
  }

  const load = async () => {
    const [unreadCount, latest] = await Promise.all([
      prisma.notification.count({ where: { userId: user.id, readAt: null } }),
      prisma.notification.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } }),
    ]);
    return { unreadCount, latestId: latest?.id ?? null, latestAt: latest?.createdAt ?? null };
  };

  const initial = await load();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let polling = false;
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      let lifetimeTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (pollTimer) clearInterval(pollTimer);
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (lifetimeTimer) clearTimeout(lifetimeTimer);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      write("retry: 3000\n\n");
      write(`event: signal\ndata: ${JSON.stringify(initial)}\n\n`);
      let last = JSON.stringify(initial);

      pollTimer = setInterval(async () => {
        if (closed || polling) return;
        polling = true;
        try {
          const signal = await load();
          const serialized = JSON.stringify(signal);
          if (serialized !== last) {
            last = serialized;
            write(`event: signal\ndata: ${serialized}\n\n`);
          }
        } catch (error) {
          console.error("[sse:notifications] poll failed", error);
        } finally {
          polling = false;
        }
      }, POLL_MS);

      heartbeatTimer = setInterval(() => write(`: heartbeat ${Date.now()}\n\n`), HEARTBEAT_MS);
      lifetimeTimer = setTimeout(() => {
        write(`event: reconnect\ndata: {"reason":"stream-rotate"}\n\n`);
        cleanup();
      }, STREAM_LIFETIME_MS);
      req.signal.addEventListener("abort", cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
