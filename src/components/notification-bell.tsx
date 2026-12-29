"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import {
  Bell,
  CalendarCheck2,
  CalendarClock,
  CalendarX2,
  CheckCheck,
  CreditCard,
  FileCheck2,
  FlaskConical,
  Info,
  ListOrdered,
  type LucideIcon,
} from "lucide-react";
import { apiFetch, errorMessage } from "@/lib/client";
import type { NotificationItem } from "@/lib/types";
import type { NotificationType } from "@/lib/constants";
import { relativeTime } from "@/lib/format";
import { cn } from "./ui";
import { useToast } from "./toast";

const ICONS: Record<NotificationType, LucideIcon> = {
  APPOINTMENT_BOOKED: CalendarCheck2,
  APPOINTMENT_CANCELLED: CalendarX2,
  APPOINTMENT_RESCHEDULED: CalendarClock,
  SCHEDULE_CHANGED: CalendarClock,
  QUEUE_TURN: ListOrdered,
  LAB_UPDATE: FlaskConical,
  REPORT_RELEASED: FileCheck2,
  PAYMENT_RECEIVED: CreditCard,
  SYSTEM: Info,
};

interface NotificationsResponse {
  items: NotificationItem[];
  unreadCount: number;
}

/**
 * Notification bell with an unread badge. The count refreshes via the
 * `/api/realtime/notifications` SSE signal, with polling as a fallback.
 */
export function NotificationBell() {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const { data, mutate } = useSWR<NotificationsResponse>("/api/notifications", {
    refreshInterval: 30000,
    revalidateOnFocus: true,
  });
  const mutateRef = useRef(mutate);
  mutateRef.current = mutate;

  // Live signal: the SSE endpoint only tells us "something changed"; we refetch the list.
  useEffect(() => {
    if (typeof window === "undefined" || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    let stopped = false;
    let lastSerialized = "";

    const connect = () => {
      if (stopped) return;
      source = new EventSource("/api/realtime/notifications");
      source.addEventListener("signal", (event) => {
        const raw = (event as MessageEvent<string>).data;
        if (raw === lastSerialized) return;
        lastSerialized = raw;
        void mutateRef.current();
      });
    };
    connect();
    return () => {
      stopped = true;
      source?.close();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) void mutate();
  }, [open, mutate]);

  const items = data?.items ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  async function openNotification(item: NotificationItem) {
    setOpen(false);
    if (!item.readAt) {
      try {
        await apiFetch(`/api/notifications/${item.id}/read`, { method: "POST" });
        void mutate();
      } catch (error) {
        toast.error(errorMessage(error));
      }
    }
    if (item.link) router.push(item.link);
  }

  async function markAllRead() {
    setMarkingAll(true);
    try {
      await apiFetch("/api/notifications/read-all", { method: "POST" });
      void mutate();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={open}
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(92vw,23rem)] origin-top-right animate-fade-in overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">
              Notifications {unreadCount > 0 && <span className="ml-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{unreadCount} new</span>}
            </p>
            <button type="button" onClick={markAllRead} disabled={markingAll || unreadCount === 0} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-slate-300">
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          </div>
          <div className="max-h-[26rem] overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500">You&apos;re all caught up.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((item) => {
                  const Icon = ICONS[item.type] ?? Info;
                  const unread = !item.readAt;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => {
                          setBusyId(item.id);
                          void openNotification(item).finally(() => setBusyId(null));
                        }}
                        className={cn("flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50", unread && "bg-brand-50/40")}
                      >
                        <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", unread ? "bg-brand-100 text-brand-700" : "bg-slate-100 text-slate-500")}>
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className={cn("text-sm text-slate-900", unread ? "font-semibold" : "font-medium")}>{item.title}</span>
                            {unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-label="Unread" />}
                          </span>
                          <span className="mt-0.5 line-clamp-3 block text-xs leading-relaxed text-slate-600">{item.body}</span>
                          <span className="mt-1 block text-[11px] text-slate-400">{relativeTime(item.createdAt)}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
