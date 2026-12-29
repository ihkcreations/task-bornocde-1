"use client";

import Link from "next/link";
import useSWR from "swr";
import { ArrowRight, CalendarDays, Clock3, FlaskConical, ListOrdered, Stethoscope, Users } from "lucide-react";
import { useSession } from "@/components/session-context";
import { Alert, AppointmentStatusBadge, Button, Card, CardHeader, EmptyState, LabStatusBadge, LoadingBlock, PageHeader, StatCard, buttonStyles, cn } from "@/components/ui";
import { errorMessage, qs } from "@/lib/client";
import { formatDate, formatDuration, formatSlotRange, formatTime, todayDhaka, toDhakaParts } from "@/lib/format";
import type { LabOrderRow, QueueStaffData } from "@/lib/types";

function greeting(): string {
  const hour = toDhakaParts(new Date()).hour;
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function DoctorHome() {
  const user = useSession();
  const doctorId = user.doctorId;
  const today = todayDhaka();

  const queueKey = doctorId ? `/api/queue${qs({ doctorId, date: today })}` : null;
  const { data: queue, error: queueError, isLoading: queueLoading, mutate: refreshQueue } = useSWR<QueueStaffData>(queueKey, { refreshInterval: 10000 });
  const { data: labData } = useSWR<{ items: LabOrderRow[] }>("/api/lab-orders?limit=6");

  if (!doctorId) {
    return <Alert tone="amber" title="No doctor profile linked">Your account is not linked to a doctor profile. Ask an administrator to check your staff account.</Alert>;
  }

  const nowServing = queue?.current ?? null;
  const nextUp = queue?.waiting.slice(0, 4) ?? [];

  return (
    <div>
      <PageHeader
        eyebrow={formatDate(today, "long")}
        title={`${greeting()}, Dr. ${user.fullName}`}
        description="Your clinic day at a glance — call patients, complete consultations and follow up on referrals."
        actions={
          <>
            <Link href="/queue" className={buttonStyles("primary", "md")}>
              <ListOrdered className="h-4 w-4" /> Open my queue
            </Link>
            <Link href="/appointments" className={buttonStyles("outline", "md")}>
              <CalendarDays className="h-4 w-4" /> Appointments
            </Link>
          </>
        }
      />

      {queueError && !queue && (
        <Alert tone="red" title="Could not load your queue" className="mb-6">
          {errorMessage(queueError)}{" "}
          <button type="button" onClick={() => void refreshQueue()} className="font-semibold underline">Try again</button>
        </Alert>
      )}

      {queueLoading && !queue ? (
        <LoadingBlock label="Loading your clinic day…" />
      ) : queue ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Patients booked today" value={queue.stats.total} hint={`${queue.upcoming.length} still to arrive`} icon={CalendarDays} tone="brand" />
            <StatCard label="Waiting now" value={queue.stats.waiting} hint={nowServing ? `Token #${nowServing.tokenNumber} is with you` : queue.stats.waiting > 0 ? "Ready to call the next patient" : "Queue is clear"} icon={Users} tone="amber" />
            <StatCard label="Completed today" value={queue.stats.completed} hint={queue.stats.lastConsultationMinutes !== null ? `Last consultation took ${formatDuration(queue.stats.lastConsultationMinutes)}` : "No consultations completed yet"} icon={Stethoscope} tone="green" />
            <StatCard label="Avg consultation" value={formatDuration(queue.stats.avgConsultationMinutes)} hint={queue.stats.usingHistoricalAverage ? `Based on your last ${queue.stats.historySampleSize} visits` : "Using schedule slot length as estimate"} icon={Clock3} tone="violet" />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
            {/* Now serving & next up */}
            <Card>
              <CardHeader title="In your room now" subtitle="Updates live as the queue moves" />
              <div className="p-5">
                {nowServing ? (
                  <div className="rounded-2xl bg-gradient-to-br from-brand-700 to-brand-900 p-5 text-white">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-100/80">In consultation</p>
                    <div className="mt-1 flex items-end justify-between gap-3">
                      <p className="text-4xl font-semibold tracking-tight">#{String(nowServing.tokenNumber).padStart(2, "0")}</p>
                      <p className="text-right text-sm text-brand-50/90">{nowServing.patient.fullName}<br /><span className="text-xs text-brand-100/75">Started {formatTime(nowServing.consultationStartedAt)} · ~{Math.max(1, nowServing.remainingMinutes)} min left est.</span></p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 py-6 text-center">
                    <p className="text-sm font-medium text-slate-700">No consultation in progress</p>
                    <p className="mt-1 text-xs text-slate-500">{nextUp.length > 0 ? `Token #${nextUp[0].tokenNumber} (${nextUp[0].patient.fullName}) is checked in and waiting.` : "Nobody is checked in right now."}</p>
                  </div>
                )}

                <div className="mt-5">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Next in line</p>
                  {nextUp.length === 0 ? (
                    <p className="text-sm text-slate-500">No checked-in patients waiting.</p>
                  ) : (
                    <ul className="space-y-2">
                      {nextUp.map((w) => (
                        <li key={w.id} className={cn("flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm", w.position === 1 ? "border-brand-200 bg-brand-50/50" : "border-slate-200")}>
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-white">#{w.tokenNumber}</span>
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-slate-900">{w.patient.fullName}</span>
                              <span className="block text-xs text-slate-500">{w.patient.mrn} · {formatSlotRange(w.slotStart, w.slotEnd)}</span>
                            </span>
                          </span>
                          <span className="shrink-0 text-right text-xs text-slate-500">~{w.estimatedWaitMinutes} min<br /><span className="text-[11px] text-slate-400">est. {formatTime(w.estimatedStart)}</span></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <Link href="/queue" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
                  Go to live queue to call patients <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </Card>

            {/* Today's list */}
            <Card>
              <CardHeader title="Today's list" subtitle="Checked-in, scheduled and completed patients" />
              <div className="max-h-[26rem] overflow-y-auto">
                {queue.waiting.length + queue.upcoming.length + queue.completed.length === 0 ? (
                  <EmptyState icon={CalendarDays} title="No patients booked today" description="Your schedule is clear for the rest of the day." />
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {[
                      ...queue.waiting.map((v) => ({ ...v, group: "Waiting" as const })),
                      ...queue.upcoming.map((v) => ({ ...v, group: "Scheduled" as const })),
                      ...queue.completed.map((v) => ({ ...v, group: "Completed" as const })),
                    ]
                      .sort((a, b) => a.tokenNumber - b.tokenNumber)
                      .map((v) => (
                        <li key={v.id} className="flex items-center justify-between gap-3 px-5 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-700">#{v.tokenNumber}</span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-slate-900">{v.patient.fullName}</p>
                              <p className="text-xs text-slate-500">{formatSlotRange(v.slotStart, v.slotEnd)}{v.group === "Waiting" && "estimatedStart" in v ? ` · est. ${formatTime((v as { estimatedStart: string }).estimatedStart)}` : ""}</p>
                            </div>
                          </div>
                          <AppointmentStatusBadge status={v.status} />
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            </Card>
          </div>
        </>
      ) : null}

      {/* Referred lab orders */}
      <Card className="mt-6">
        <CardHeader
          title="Referred diagnostic orders"
          subtitle="Latest lab orders you referred — results appear here as the lab processes them"
          action={
            <Link href="/lab" className={buttonStyles("outline", "sm")}>
              <FlaskConical className="h-3.5 w-3.5" /> All lab orders
            </Link>
          }
        />
        {!labData ? (
          <LoadingBlock label="Loading lab orders…" />
        ) : labData.items.length === 0 ? (
          <EmptyState icon={FlaskConical} title="No lab orders yet" description="Order tests for a checked-in patient from the Diagnostics page." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {labData.items.map((order) => (
              <li key={order.id}>
                <Link href={`/lab/${order.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{order.patient.fullName} <span className="font-normal text-slate-400">· {order.orderNumber}</span></p>
                    <p className="truncate text-xs text-slate-500">{order.tests.join(", ")}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    {order.invoice && order.invoice.balanceDue > 0 && <span className="text-xs font-medium text-rose-600">Due {order.invoice.balanceDue.toLocaleString()}৳</span>}
                    <LabStatusBadge status={order.status} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
