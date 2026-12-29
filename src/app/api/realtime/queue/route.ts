import { NextRequest } from "next/server";
import { getClientIp, getSessionUser, toActor } from "@/server/auth";
import { AppError, errorResponse } from "@/server/errors";
import { isValidDateString, todayDhaka } from "@/lib/format";
import { getPublicQueue, getStaffQueue } from "@/server/services/appointments";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const POLL_MS = 1500;
const HEARTBEAT_MS = 15_000;
// Streams rotate before the serverless function limit; EventSource reconnects
// automatically (we send a 2s retry hint), so on Vercel the client sees a
// seamless feed while local dev keeps one connection open until rotation.
const STREAM_LIFETIME_MS = 50_000;

/**
 * Server-Sent Events feed for a doctor's live queue.
 * ?mode=public returns the token-only snapshot (patients / waiting-room screens);
 * default returns the staff snapshot (requires staff role + branch access).
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return Response.json({ error: { code: "UNAUTHENTICATED", message: "Please sign in to continue." } }, { status: 401 });
    }
    const actor = toActor(user, await getClientIp(req));
    const sp = req.nextUrl.searchParams;
    const doctorId = sp.get("doctorId") ?? "";
    const date = sp.get("date") || todayDhaka();
    const mode = sp.get("mode") === "public" ? "public" : "staff";
    if (!doctorId) {
      return Response.json({ error: { code: "BAD_REQUEST", message: "doctorId is required." } }, { status: 400 });
    }
    if (!isValidDateString(date)) {
      return Response.json({ error: { code: "UNPROCESSABLE", message: "Invalid date." } }, { status: 422 });
    }

    const load = () => (mode === "public" ? getPublicQueue(actor, { doctorId, date }) : getStaffQueue(actor, { doctorId, date }));
    // Authorise and produce the first snapshot before opening the stream.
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
          if (closed) return false;
          try {
            controller.enqueue(encoder.encode(chunk));
            return true;
          } catch {
            cleanup();
            return false;
          }
        };

        const fingerprint = (snapshot: unknown) => JSON.stringify({ ...(snapshot as Record<string, unknown>), generatedAt: "" });

        write("retry: 2000\n\n");
        write(`event: snapshot\ndata: ${JSON.stringify(initial)}\n\n`);
        let lastFingerprint = fingerprint(initial);

        pollTimer = setInterval(async () => {
          if (closed || polling) return;
          polling = true;
          try {
            const snapshot = await load();
            if (closed) return;
            const next = fingerprint(snapshot);
            if (next !== lastFingerprint) {
              lastFingerprint = next;
              write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
            }
          } catch (error) {
            if (error instanceof AppError) {
              write(`event: error\ndata: ${JSON.stringify({ code: error.code, message: error.message })}\n\n`);
              cleanup();
              return;
            }
            console.error("[sse:queue] poll failed", error);
          } finally {
            polling = false;
          }
        }, POLL_MS);

        heartbeatTimer = setInterval(() => {
          write(`: heartbeat ${Date.now()}\n\n`);
        }, HEARTBEAT_MS);

        lifetimeTimer = setTimeout(() => {
          write(`event: reconnect\ndata: {"reason":"stream-rotate"}\n\n`);
          cleanup();
        }, STREAM_LIFETIME_MS);

        req.signal.addEventListener("abort", cleanup);
      },
      cancel() {
        // The consumer disconnected; timers are cleared via the abort listener
        // registered on the request signal, and the stream is already closed.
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
  } catch (error) {
    return errorResponse(error);
  }
}
