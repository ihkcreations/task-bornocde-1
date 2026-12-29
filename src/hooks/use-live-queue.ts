"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { qs } from "@/lib/client";

interface LiveQueueState<T> {
  data: T | undefined;
  error: unknown;
  isLoading: boolean;
  connected: boolean;
  lastEventAt: number | null;
  refresh: () => void;
}

/**
 * Subscribes to a doctor's queue.
 *
 * Transport strategy:
 * 1. Server-Sent Events (`/api/realtime/queue`) push a fresh snapshot whenever
 *    the queue changes — no page refresh needed.
 * 2. SWR acts as a REST fallback: it loads the initial snapshot and polls
 *    slowly while SSE is down (or every 20s as a safety net while connected).
 *    When SSE rotates the connection (~50s stream lifetime) the browser's
 *    EventSource reconnects automatically using the server's retry hint.
 */
export function useLiveQueue<T>(doctorId: string | null, date: string, mode: "staff" | "public"): LiveQueueState<T> {
  const [connected, setConnected] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<number | null>(null);
  const snapshotKey = doctorId ? `/api/queue${qs({ doctorId, date, public: mode === "public" ? 1 : undefined })}` : null;

  const { data, error, isLoading, mutate } = useSWR<T>(snapshotKey, {
    refreshInterval: connected ? 20000 : 4000,
    revalidateOnFocus: true,
  });

  // Keep a ref so the EventSource handler always writes into the latest mutate.
  const mutateRef = useRef(mutate);
  mutateRef.current = mutate;

  useEffect(() => {
    if (!doctorId || typeof window === "undefined" || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      const url = `/api/realtime/queue${qs({ doctorId, date, mode })}`;
      source = new EventSource(url);
      source.onopen = () => {
        if (stopped) return;
        setConnected(true);
      };
      source.onerror = () => {
        if (stopped) return;
        // EventSource reconnects automatically; reflect the state in the UI.
        setConnected(false);
      };
      source.addEventListener("snapshot", (event) => {
        try {
          const payload = JSON.parse((event as MessageEvent<string>).data) as T;
          setLastEventAt(Date.now());
          setConnected(true);
          void mutateRef.current(payload, { revalidate: false });
        } catch {
          // Ignore malformed frames; the next snapshot will correct the view.
        }
      });
      source.addEventListener("error", () => setConnected(false));
    };

    connect();
    return () => {
      stopped = true;
      source?.close();
    };
  }, [doctorId, date, mode]);

  return {
    data,
    error,
    isLoading: !data && isLoading,
    connected,
    lastEventAt,
    refresh: () => {
      void mutate();
    },
  };
}
