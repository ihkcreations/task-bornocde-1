"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Hourglass,
  ListOrdered,
  Phone,
  Play,
  RefreshCw,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useSession } from "@/components/session-context";
import { useLiveQueue } from "@/hooks/use-live-queue";
import { CompleteConsultationModal, type CompleteTarget } from "@/components/appointments";
import { useToast } from "@/components/toast";
import {
  Alert,
  AppointmentStatusBadge,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  InvoiceStatusBadge,
  LoadingBlock,
  PageHeader,
  Select,
  StatCard,
  cn,
} from "@/components/ui";
import { apiFetch, errorMessage, qs } from "@/lib/client";
import { formatDuration, formatMoney, formatSlotRange, formatTime, todayDhaka } from "@/lib/format";
import type { DoctorItem, QueueStaffData } from "@/lib/types";

function ElapsedSince({ since, className }: { since: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return <span className={className}>{mins}m {String(secs).padStart(2, "0")}s</span>;
}

export function QueueBoard({ initialDoctorId }: { initialDoctorId?: string }) {
  const user = useSession();
  const toast = useToast();
  const today = todayDhaka();
  const isDoctor = user.role === "DOCTOR";
  const canCheckIn = user.role === "ADMIN" || user.role === "RECEPTIONIST";
  const canCallNext = user.role === "ADMIN" || user.role === "RECEPTIONIST" || isDoctor;
  const canComplete = isDoctor || user.role === "ADMIN";

  const [doctorId, setDoctorId] = useState(initialDoctorId ?? "");
  const [calling, setCalling] = useState(false);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [completeTarget, setCompleteTarget] = useState<CompleteTarget | null>(null);

  const { data: doctorData } = useSWR<{ doctors: DoctorItem[] }>("/api/doctors");
  const eligibleDoctors = useMemo(() => {
    const all = (doctorData?.doctors ?? []).filter((d) => d.isActive);
    if (isDoctor) return all.filter((d) => d.id === user.doctorId);
    if (user.role === "ADMIN") return all;
    return all.filter((d) => d.branchId === user.branchId);
  }, [doctorData, isDoctor, user.doctorId, user.role, user.branchId]);

  useEffect(() => {
    if (!doctorId && eligibleDoctors.length > 0) {
      setDoctorId(eligibleDoctors[0].id);
    }
  }, [doctorId, eligibleDoctors]);

  const { data, error, isLoading, connected, lastEventAt, refresh } = useLiveQueue<QueueStaffData>(doctorId || null, today, "staff");

  async function callNext() {
    if (!doctorId) return;
    setCalling(true);
    try {
      const started = await apiFetch<{ id: string; tokenNumber: number; patientName: string }>("/api/queue/call-next", {
        method: "POST",
        body: { doctorId, date: today },
      });
      toast.success(`Now serving token #${started.tokenNumber} — ${started.patientName}`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      refresh();
    } finally {
      setCalling(false);
    }
  }

  async function checkIn(appointmentId: string, name: string, token: number) {
    setCheckingInId(appointmentId);
    try {
      await apiFetch(`/api/appointments/${appointmentId}/check-in`, { method: "POST" });
      toast.success(`${name} checked in · token #${token}`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      refresh();
    } finally {
      setCheckingInId(null);
    }
  }

  if (!isDoctor && eligibleDoctors.length === 0 && doctorData) {
    return (
      <div>
        <PageHeader title="Live queue" />
        <EmptyState icon={Users} title="No active doctors in your branch" description="Ask an administrator to assign doctors to this branch." />
      </div>
    );
  }

  const stats = data?.stats;

  return (
    <div>
      <PageHeader
        eyebrow={`Today · ${formatTime(data?.generatedAt ?? new Date())} Dhaka time`}
        title="Live queue"
        description="Call the next checked-in patient, complete consultations and keep waiting times visible. Patients see their own position update automatically."
        actions={
          <>
            {!isDoctor && (
              <Select value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className="w-64" aria-label="Select doctor">
                {eligibleDoctors.map((d) => (
                  <option key={d.id} value={d.id}>Dr. {d.fullName} — {d.specialization}{d.branchCode ? ` · ${d.branchCode}` : ""}</option>
                ))}
              </Select>
            )}
            {connected ? (
              <Badge tone="green" dot pulse>Live</Badge>
            ) : (
              <Badge tone="amber" dot><WifiOff className="h-3 w-3" /> Reconnecting…</Badge>
            )}
            <Button variant="outline" size="icon" onClick={refresh} aria-label="Refresh queue" title="Refresh"><RefreshCw className="h-4 w-4" /></Button>
          </>
        }
      />

      {Boolean(error) && !data && (
        <Alert tone="red" title="Could not load the queue">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={refresh}>Try again</button></Alert>
      )}

      {isLoading && !data ? (
        <LoadingBlock label="Loading live queue…" />
      ) : data && stats ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Waiting now" value={stats.waiting} hint={`${stats.total} patients booked today`} icon={Users} tone="amber" />
            <StatCard label="Completed today" value={stats.completed} hint="Consultations finished" icon={CheckCircle2} tone="green" />
            <StatCard label="Avg consultation" value={formatDuration(stats.avgConsultationMinutes)} hint={stats.usingHistoricalAverage ? `From last ${stats.historySampleSize} completed visits` : "Using slot length as estimate"} icon={Clock3} tone="brand" />
            <StatCard label="Last consultation" value={stats.lastConsultationMinutes !== null ? formatDuration(stats.lastConsultationMinutes) : "—"} hint={data.current ? `Token #${data.current.tokenNumber} in room now` : "No one in the room"} icon={Hourglass} tone="violet" />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
            {/* Now serving */}
            <Card className="overflow-hidden">
              <CardHeader
                title="Consultation room"
                subtitle={`Dr. ${data.doctor.fullName} · ${data.doctor.specialization} · ${data.doctor.branchName ?? ""}`}
                action={<span className="text-xs text-slate-400">{connected ? "Updates live" : "Polling every few seconds"}</span>}
              />
              <div className="p-5">
                {data.current ? (
                  <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 via-brand-800 to-brand-950 p-5 text-white">
                    <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
                    <div className="relative">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-100/80">Now serving</p>
                      <div className="mt-1 flex flex-wrap items-end justify-between gap-4">
                        <div>
                          <p className="text-5xl font-semibold tracking-tight">#{String(data.current.tokenNumber).padStart(2, "0")}</p>
                          <p className="mt-1 text-sm text-brand-50/80">Slot {formatSlotRange(data.current.slotStart, data.current.slotEnd)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-white">In room for <ElapsedSince since={data.current.consultationStartedAt ?? data.generatedAt} /></p>
                          <p className="mt-0.5 text-xs text-brand-100/80">Started {formatTime(data.current.consultationStartedAt)} · ~{Math.max(1, data.current.remainingMinutes)} min remaining (est.)</p>
                        </div>
                      </div>
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/10 px-4 py-3 ring-1 ring-inset ring-white/15">
                        <div className="min-w-0">
                          <p className="truncate text-base font-semibold">{data.current.patient.fullName}</p>
                          <p className="text-xs text-brand-50/80">{data.current.patient.mrn} · {data.current.patient.phone}{data.current.waitedMinutes !== null ? ` · waited ${formatDuration(data.current.waitedMinutes)}` : ""}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {data.current.invoice && data.current.invoice.balanceDue > 0 && data.current.invoice.status !== "CANCELLED" && (
                            <Badge tone="amber">Due {formatMoney(data.current.invoice.balanceDue)}</Badge>
                          )}
                          {canComplete && (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="!bg-white !text-slate-900 hover:!bg-slate-100"
                              onClick={() => setCompleteTarget({ id: data.current!.id, tokenNumber: data.current!.tokenNumber, patientName: data.current!.patient.fullName, patientMrn: data.current!.patient.mrn })}
                            >
                              Complete consultation
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center">
                    <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200"><ListOrdered className="h-6 w-6" /></span>
                    <p className="mt-3 text-sm font-semibold text-slate-800">No consultation in progress</p>
                    <p className="mt-1 text-sm text-slate-500">
                      {data.waiting.length > 0
                        ? `Token #${data.waiting[0].tokenNumber} · ${data.waiting[0].patient.fullName} is next in line.`
                        : "Check in arriving patients below and they will appear in the waiting list."}
                    </p>
                  </div>
                )}

                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                  {canCallNext && (
                    <Button
                      size="lg"
                      className="sm:min-w-48"
                      onClick={() => void callNext()}
                      loading={calling}
                      disabled={Boolean(data.current) || data.waiting.length === 0}
                      title={data.current ? "Complete the current consultation first" : data.waiting.length === 0 ? "No checked-in patients waiting" : "Call the next patient"}
                    >
                      <Play className="h-4 w-4" /> Call next patient
                    </Button>
                  )}
                  <p className="text-xs leading-relaxed text-slate-500">
                    {data.current
                      ? `Finish token #${data.current.tokenNumber}'s consultation before calling the next patient — the server enforces this too.`
                      : data.waiting.length > 0
                        ? `Calling next will start token #${data.waiting[0].tokenNumber} (${data.waiting[0].patient.fullName}) and notify them instantly.`
                        : "No checked-in patients are waiting right now."}
                  </p>
                </div>
              </div>
            </Card>

            {/* Waiting list */}
            <Card className="overflow-hidden">
              <CardHeader
                title="Waiting list"
                subtitle={`${data.waiting.length} checked in · served in serial (token) order`}
                action={<Badge tone="amber">{data.waiting.length} waiting</Badge>}
              />
              {data.waiting.length === 0 ? (
                <EmptyState icon={UserCheck} title="Nobody is waiting" description="Checked-in patients appear here instantly, with an estimated time based on the doctor's average consultation length." />
              ) : (
                <ul className="max-h-[30rem] divide-y divide-slate-100 overflow-y-auto">
                  {data.waiting.map((w) => (
                    <li key={w.id} className={cn("px-5 py-3.5", w.position === 1 && "bg-brand-50/50")}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-semibold", w.position === 1 ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700")}>#{w.tokenNumber}</span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {w.patient.fullName}
                              {w.position === 1 && <span className="ml-2 rounded-full bg-brand-600/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700">Next up</span>}
                            </p>
                            <p className="text-xs text-slate-500">{w.patient.mrn} · {w.patient.phone} · slot {formatSlotRange(w.slotStart, w.slotEnd)}</p>
                            <p className="mt-1 text-xs text-slate-500">
                              Checked in {formatTime(w.checkedInAt)}{w.checkedInAt ? ` (${formatDuration(Math.max(0, Math.round((new Date(data.generatedAt).getTime() - new Date(w.checkedInAt).getTime()) / 60000)))} ago)` : ""}
                            </p>
                            {w.invoice && w.invoice.balanceDue > 0 && w.invoice.status !== "CANCELLED" && (
                              <p className="mt-1 text-xs font-medium text-rose-600">Invoice {w.invoice.invoiceNumber} · {formatMoney(w.invoice.balanceDue)} due</p>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold text-slate-900">~{w.estimatedWaitMinutes} min</p>
                          <p className="text-xs text-slate-500">est. {formatTime(w.estimatedStart)}</p>
                          <p className="mt-1 text-[11px] text-slate-400">position {w.position}</p>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {data.current && (
                <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                  ETA uses the doctor&apos;s average consultation length of {stats.avgConsultationMinutes} min{stats.usingHistoricalAverage ? " (from completed visits)" : " (schedule default)"}.
                </div>
              )}
            </Card>
          </div>

          {data.needsReschedule.length > 0 && (
            <Card className="mt-6 border-orange-200">
              <CardHeader title="Needs rescheduling" subtitle="Schedule changes affected these patients today" />
              <ul className="divide-y divide-orange-100">
                {data.needsReschedule.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">#{v.tokenNumber} · {v.patient.fullName} <span className="font-normal text-slate-500">· {formatSlotRange(v.slotStart, v.slotEnd)}</span></p>
                      <p className="text-xs text-orange-800">{v.needsRescheduleReason}</p>
                    </div>
                    <Link href={`/appointments?date=${data.date}&status=NEEDS_RESCHEDULE`} className="text-xs font-semibold text-brand-700 hover:underline">Open in appointments →</Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {/* Upcoming / not yet arrived */}
            <Card className="overflow-hidden">
              <CardHeader title="Still to arrive" subtitle="Scheduled patients who have not checked in yet" action={<Badge tone="blue">{data.upcoming.length}</Badge>} />
              {data.upcoming.length === 0 ? (
                <EmptyState icon={CalendarClock} title="Everyone scheduled today has arrived" description="Walk-in bookings made for today will appear here once they are added." />
              ) : (
                <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                  {data.upcoming.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-700">#{v.tokenNumber}</span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{v.patient.fullName}</p>
                          <p className="text-xs text-slate-500">{formatSlotRange(v.slotStart, v.slotEnd)} · {v.patient.phone}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {v.invoice ? <InvoiceStatusBadge status={v.invoice.status} /> : null}
                        {canCheckIn ? (
                          <Button size="sm" variant="outline" loading={checkingInId === v.id} onClick={() => void checkIn(v.id, v.patient.fullName, v.tokenNumber)}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Check in
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">Awaiting reception</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Completed */}
            <Card className="overflow-hidden">
              <CardHeader title="Completed today" subtitle="Finished consultations with actual durations" action={<Badge tone="green">{data.completed.length}</Badge>} />
              {data.completed.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="No consultations completed yet" description="Completed visits will show their actual duration and wait time here." />
              ) : (
                <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                  {data.completed.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-xs font-semibold text-emerald-700">#{v.tokenNumber}</span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{v.patient.fullName}</p>
                          <p className="text-xs text-slate-500">Finished {formatTime(v.completedAt)}{v.waitedMinutes !== null ? ` · waited ${formatDuration(v.waitedMinutes)}` : ""}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge tone="slate">{v.durationMinutes !== null ? formatDuration(v.durationMinutes) : "—"}</Badge>
                        <AppointmentStatusBadge status={v.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5"><Wifi className="h-3.5 w-3.5" /> {connected ? "Connected to the live stream" : "Falling back to polling"}</span>
            {lastEventAt && <span className="inline-flex items-center gap-1.5"><BellRing className="h-3.5 w-3.5" /> Last update {formatTime(new Date(lastEventAt))}</span>}
            <Link href={`/queue${qs({ doctorId })}`} className="inline-flex items-center gap-1.5 hover:text-slate-600"><Phone className="h-3.5 w-3.5" /> Keep this board open on a waiting-room screen</Link>
          </div>
        </>
      ) : null}

      {completeTarget && (
        <CompleteConsultationModal
          target={completeTarget}
          onClose={() => setCompleteTarget(null)}
          onDone={() => {
            setCompleteTarget(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
