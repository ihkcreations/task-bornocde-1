"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import useSWR from "swr";
import {
  CalendarClock,
  CalendarOff,
  CheckCircle2,
  Clock3,
  Pencil,
  Plus,
  Stethoscope,
  Trash2,
  UserCog,
} from "lucide-react";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Textarea,
  cn,
} from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/client";
import { OVERRIDE_TYPE_LABELS, type OverrideType } from "@/lib/constants";
import { formatDate, formatDateTime, formatMoney, formatTime, timeToMinutes, todayDhaka, weekdayName } from "@/lib/format";
import type { DoctorItem, OverrideItem, ScheduleItem, ScheduleOverview } from "@/lib/types";

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mon … Sun (clinic week view starting Monday)

function slotCount(startTime: string, endTime: string, slotMinutes: number): number {
  const diff = timeToMinutes(endTime) - timeToMinutes(startTime);
  return diff > 0 && slotMinutes > 0 ? Math.floor(diff / slotMinutes) : 0;
}

export function SchedulesPage({ initialDoctorId }: { initialDoctorId?: string }) {
  const user = useSession();
  const toast = useToast();
  const isAdmin = user.role === "ADMIN";
  const today = todayDhaka();

  const [doctorId, setDoctorId] = useState(isAdmin ? initialDoctorId ?? "" : user.doctorId ?? "");
  const { data: doctorData } = useSWR<{ doctors: DoctorItem[] }>("/api/doctors?all=1");
  const doctors = useMemo(() => (doctorData?.doctors ?? []).filter((d) => isAdmin || d.id === user.doctorId), [doctorData, isAdmin, user.doctorId]);

  useEffect(() => {
    if (isAdmin && !doctorId && doctors.length > 0) setDoctorId(doctors[0].id);
  }, [isAdmin, doctorId, doctors]);

  const key = doctorId ? `/api/schedules?doctorId=${encodeURIComponent(doctorId)}` : null;
  const { data: overview, error, isLoading, mutate } = useSWR<ScheduleOverview>(key);

  const [sessionModal, setSessionModal] = useState<{ mode: "create" } | { mode: "edit"; schedule: ScheduleItem } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduleItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  async function deleteSession() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/schedules/${deleteTarget.id}`, { method: "DELETE" });
      toast.success("Session removed.");
      setDeleteTarget(null);
      void mutate();
    } catch (err) {
      toast.error(errorMessage(err));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function removeOverride(o: OverrideItem) {
    try {
      await apiFetch(`/api/schedules/overrides/${o.id}`, { method: "DELETE" });
      toast.success(`Schedule change on ${formatDate(o.date)} removed — the regular weekly schedule applies again.`);
      void mutate();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const byDay = useMemo(() => {
    const map = new Map<number, ScheduleItem[]>();
    for (const day of DAY_ORDER) map.set(day, []);
    for (const s of overview?.schedules ?? []) {
      const list = map.get(s.dayOfWeek) ?? [];
      list.push(s);
      map.set(s.dayOfWeek, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return map;
  }, [overview]);

  const upcomingOverrides = (overview?.overrides ?? []).filter((o) => o.date >= today);
  const pastOverrides = (overview?.overrides ?? []).filter((o) => o.date < today).reverse();

  return (
    <div>
      <PageHeader
        eyebrow={isAdmin ? "Availability management" : "My availability"}
        title={isAdmin ? "Doctors & schedules" : "My schedule"}
        description={
          isAdmin
            ? "Define weekly sessions, adjust fees and handle day-specific changes. Affected appointments are flagged and patients notified automatically."
            : "Your weekly sessions and upcoming changes. Need a day off or shorter hours? Create a schedule change and affected patients are notified instantly."
        }
        actions={
          <>
            {isAdmin && (
              <Select value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className="w-64" aria-label="Select doctor">
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>Dr. {d.fullName} — {d.specialization}{d.isActive ? "" : " (inactive)"}</option>
                ))}
              </Select>
            )}
            {isAdmin && overview && (
              <Button variant="outline" onClick={() => setProfileOpen(true)}><UserCog className="h-4 w-4" /> Profile &amp; fee</Button>
            )}
            {isAdmin && overview && (
              <Button variant="outline" onClick={() => setSessionModal({ mode: "create" })}><Plus className="h-4 w-4" /> Add session</Button>
            )}
            {overview && (
              <Button onClick={() => setOverrideOpen(true)}><CalendarOff className="h-4 w-4" /> Create schedule change</Button>
            )}
          </>
        }
      />

      {error && !overview && (
        <Alert tone="red" title="Could not load the schedule">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button></Alert>
      )}

      {isLoading && !overview ? (
        <LoadingBlock label="Loading schedule…" />
      ) : overview ? (
        <>
          {/* Doctor summary */}
          <Card className="mb-6 p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600/10 text-brand-700"><Stethoscope className="h-6 w-6" /></span>
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Dr. {overview.doctor.fullName}</h2>
                  <p className="text-sm text-slate-500">{overview.doctor.specialization} · {overview.doctor.branchName ?? "No branch assigned"}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone="brand">Consultation {formatMoney(overview.doctor.consultationFee)}</Badge>
                {overview.doctor.isAcceptingAppointments ? <Badge tone="green" dot>Accepting appointments</Badge> : <Badge tone="amber" dot>Not accepting new bookings</Badge>}
                {!overview.doctor.isActive && <Badge tone="slate">Inactive account</Badge>}
              </div>
            </div>
          </Card>

          {/* Weekly sessions */}
          <Card className="overflow-hidden">
            <CardHeader
              title="Weekly availability"
              subtitle="Recurring sessions — every slot in a session can hold exactly one appointment"
              action={isAdmin ? <Button size="sm" variant="outline" onClick={() => setSessionModal({ mode: "create" })}><Plus className="h-3.5 w-3.5" /> Add session</Button> : undefined}
            />
            <div className="grid gap-px bg-slate-100 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
              {DAY_ORDER.map((day) => {
                const sessions = byDay.get(day) ?? [];
                return (
                  <div key={day} className={cn("min-h-[9rem] bg-white p-4", day === new Date(`${today}T00:00:00Z`).getUTCDay() && "bg-brand-50/40")}>
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{weekdayName(day).slice(0, 3)}</p>
                      {day === new Date(`${today}T00:00:00Z`).getUTCDay() && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-semibold text-white">Today</span>}
                    </div>
                    {sessions.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-slate-200 px-2 py-3 text-center text-[11px] text-slate-400">No sessions</p>
                    ) : (
                      <ul className="space-y-2">
                        {sessions.map((s) => (
                          <li key={s.id} className={cn("rounded-xl border px-3 py-2.5", s.isActive ? "border-slate-200 bg-white" : "border-slate-200 bg-slate-50 opacity-70")}>
                            <p className="text-sm font-semibold text-slate-900">{s.startTime}–{s.endTime}</p>
                            <p className="text-[11px] text-slate-500">{s.slotMinutes}-min slots · {slotCount(s.startTime, s.endTime, s.slotMinutes)} slots{s.isActive ? "" : " · inactive"}</p>
                            {isAdmin && (
                              <div className="mt-2 flex gap-1">
                                <button type="button" onClick={() => setSessionModal({ mode: "edit", schedule: s })} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"><Pencil className="h-3 w-3" /> Edit</button>
                                <button type="button" onClick={() => setDeleteTarget(s)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50"><Trash2 className="h-3 w-3" /> Delete</button>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
            {isAdmin && (
              <p className="border-t border-slate-100 px-5 py-3 text-xs leading-relaxed text-slate-500">
                Sessions that already have upcoming bookings cannot be shortened, moved or deleted (you&apos;ll get a clear conflict message). Use a <span className="font-medium text-slate-700">schedule change</span> for a specific date — affected patients are notified and appointments are released for rescheduling.
              </p>
            )}
          </Card>

          {/* Overrides */}
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Card className="overflow-hidden">
              <CardHeader title="Upcoming schedule changes" subtitle="Day-off and modified-hours overrides that replace the weekly sessions" action={<Badge tone="orange">{upcomingOverrides.length}</Badge>} />
              {upcomingOverrides.length === 0 ? (
                <EmptyState icon={CalendarOff} title="No upcoming changes" description="Create a schedule change when the doctor takes leave or works different hours on a specific date." action={<Button size="sm" onClick={() => setOverrideOpen(true)}><Plus className="h-3.5 w-3.5" /> Create schedule change</Button>} />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {upcomingOverrides.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-slate-900">{formatDate(o.date, "weekday")}</p>
                          <Badge tone={o.type === "DAY_OFF" ? "orange" : "amber"}>{OVERRIDE_TYPE_LABELS[o.type]}</Badge>
                          {o.type === "MODIFIED_HOURS" && <span className="text-xs font-medium text-slate-600">{o.startTime}–{o.endTime} · {o.slotMinutes ?? 20}-min slots</span>}
                        </div>
                        <p className="mt-1 text-sm text-slate-600">{o.reason}</p>
                        <p className="mt-1 text-[11px] text-slate-400">Created by {o.createdByName ?? "staff"} · {formatDateTime(o.createdAt)}</p>
                      </div>
                      <Button size="sm" variant="dangerOutline" onClick={() => void removeOverride(o)}><Trash2 className="h-3.5 w-3.5" /> Remove</Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="overflow-hidden">
              <CardHeader title="Recent past changes" subtitle="Kept for reference and audit" action={<Badge tone="slate">{pastOverrides.length}</Badge>} />
              {pastOverrides.length === 0 ? (
                <EmptyState icon={Clock3} title="No past changes" description="Changes from the last two weeks appear here." />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {pastOverrides.map((o) => (
                    <li key={o.id} className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-slate-900">{formatDate(o.date, "weekday")}</p>
                        <Badge tone="slate">{OVERRIDE_TYPE_LABELS[o.type]}</Badge>
                        {o.type === "MODIFIED_HOURS" && <span className="text-xs text-slate-500">{o.startTime}–{o.endTime}</span>}
                      </div>
                      <p className="mt-0.5 text-sm text-slate-600">{o.reason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      ) : !isAdmin && !user.doctorId ? (
        <Alert tone="amber">Your account is not linked to a doctor profile.</Alert>
      ) : null}

      {sessionModal && overview && isAdmin && (
        <SessionModal
          doctorId={overview.doctor.id}
          schedule={sessionModal.mode === "edit" ? sessionModal.schedule : null}
          defaultDay={new Date(`${today}T00:00:00Z`).getUTCDay()}
          onClose={() => setSessionModal(null)}
          onSaved={() => {
            setSessionModal(null);
            void mutate();
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          open
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => void deleteSession()}
          title="Delete this session?"
          description={`${weekdayName(deleteTarget.dayOfWeek)} · ${deleteTarget.startTime}–${deleteTarget.endTime} (${deleteTarget.slotMinutes}-min slots)`}
          confirmLabel="Delete session"
          tone="danger"
          loading={deleting}
        >
          <p className="text-sm text-slate-600">Patients can no longer book this weekly session. If any upcoming appointments are booked in it, the deletion is refused and you&apos;ll be told how many are affected.</p>
        </ConfirmDialog>
      )}

      {overrideOpen && overview && (
        <OverrideModal
          doctorId={overview.doctor.id}
          doctorName={overview.doctor.fullName}
          onClose={() => setOverrideOpen(false)}
          onSaved={() => void mutate()}
        />
      )}

      {profileOpen && overview && isAdmin && (
        <DoctorProfileModal
          doctor={overview.doctor}
          onClose={() => setProfileOpen(false)}
          onSaved={() => {
            setProfileOpen(false);
            void mutate();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Session create/edit modal
// ---------------------------------------------------------------------------
function SessionModal({ doctorId, schedule, defaultDay, onClose, onSaved }: { doctorId: string; schedule: ScheduleItem | null; defaultDay: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const editing = Boolean(schedule);
  const [dayOfWeek, setDayOfWeek] = useState(schedule?.dayOfWeek ?? defaultDay);
  const [startTime, setStartTime] = useState(schedule?.startTime ?? "17:00");
  const [endTime, setEndTime] = useState(schedule?.endTime ?? "21:00");
  const [slotMinutes, setSlotMinutes] = useState(String(schedule?.slotMinutes ?? 20));
  const [isActive, setIsActive] = useState(schedule?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const minutes = Number(slotMinutes);
  const slots = Number.isFinite(minutes) ? slotCount(startTime, endTime, minutes) : 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (editing && schedule) {
        await apiFetch(`/api/schedules/${schedule.id}`, { method: "PATCH", body: { startTime, endTime, slotMinutes: minutes, isActive } });
        toast.success("Session updated.");
      } else {
        await apiFetch("/api/schedules", { method: "POST", body: { doctorId, dayOfWeek, startTime, endTime, slotMinutes: minutes } });
        toast.success(`Session added for ${weekdayName(dayOfWeek)}.`);
      }
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? "Edit weekly session" : "Add weekly session"}
      description={editing ? `${weekdayName(schedule!.dayOfWeek)} · ${schedule!.startTime}–${schedule!.endTime}` : "A recurring availability window. Slots are generated automatically."}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="session-form" loading={saving}>{editing ? "Save changes" : "Add session"}</Button>
        </>
      }
    >
      <form id="session-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="red" title="Could not save session">{error}</Alert>}
        {!editing && (
          <Field label="Weekday" htmlFor="session-day" required>
            <Select id="session-day" value={dayOfWeek} onChange={(e) => setDayOfWeek(Number(e.target.value))}>
              {DAY_ORDER.map((d) => <option key={d} value={d}>{weekdayName(d)}</option>)}
            </Select>
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Start time" htmlFor="session-start" required hint="24-hour (Dhaka)">
            <Input id="session-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
          </Field>
          <Field label="End time" htmlFor="session-end" required>
            <Input id="session-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
          </Field>
          <Field label="Slot length (min)" htmlFor="session-slot" required>
            <Input id="session-slot" type="number" min={5} max={240} step={5} value={slotMinutes} onChange={(e) => setSlotMinutes(e.target.value)} required />
          </Field>
        </div>
        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
          {slots > 0 ? <><span className="font-semibold text-slate-900">{slots} slot{slots === 1 ? "" : "s"}</span> of {minutes} minutes · first {startTime} · last starts {(() => { const total = timeToMinutes(startTime) + (slots - 1) * minutes; return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`; })()}</> : <span className="text-rose-600">The session must be longer than one slot.</span>}
        </div>
        {editing && (
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 px-4 py-3 text-sm">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
            <span><span className="block font-medium text-slate-800">Session is active</span><span className="block text-xs text-slate-500">Inactive sessions keep their history but stop generating new bookable slots.</span></span>
          </label>
        )}
        <p className="text-xs leading-relaxed text-slate-500">Sessions must not overlap with another active session on the same weekday. If future appointments already exist in changed hours, the save is refused so no patient is silently dropped.</p>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Schedule override modal
// ---------------------------------------------------------------------------
interface OverrideResult {
  affectedCount: number;
  affectedAppointments: { id: string; tokenNumber: number; patientName: string; patientPhone: string; slotStart: string }[];
}

function OverrideModal({ doctorId, doctorName, onClose, onSaved }: { doctorId: string; doctorName: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const today = todayDhaka();
  const [date, setDate] = useState(today);
  const [type, setType] = useState<OverrideType>("DAY_OFF");
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("13:00");
  const [slotMinutes, setSlotMinutes] = useState("20");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<OverrideResult | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (reason.trim().length < 3) {
      setError("Please provide a short reason (at least 3 characters).");
      return;
    }
    setSaving(true);
    try {
      const response = await apiFetch<OverrideResult>("/api/schedules/overrides", {
        method: "POST",
        body: {
          doctorId,
          date,
          type,
          reason: reason.trim(),
          startTime: type === "MODIFIED_HOURS" ? startTime : undefined,
          endTime: type === "MODIFIED_HOURS" ? endTime : undefined,
          slotMinutes: type === "MODIFIED_HOURS" ? Number(slotMinutes) : undefined,
        },
      });
      setResult({ affectedCount: response.affectedCount, affectedAppointments: response.affectedAppointments });
      toast.success(response.affectedCount > 0 ? `Schedule change saved · ${response.affectedCount} appointment(s) released and patients notified.` : "Schedule change saved. No existing appointments were affected.");
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (result) {
    return (
      <Modal
        open
        onClose={onClose}
        title="Schedule change saved"
        description={`Dr. ${doctorName} · ${formatDate(date, "weekday")} · ${OVERRIDE_TYPE_LABELS[type]}`}
        size="md"
        footer={<Button onClick={onClose}>Done</Button>}
      >
        <div className="space-y-4">
          {result.affectedCount > 0 ? (
            <>
              <Alert tone="green" icon={CheckCircle2} title={`${result.affectedCount} appointment${result.affectedCount === 1 ? "" : "s"} need a new time`}>
                Each affected patient was notified (portal + simulated SMS/email), reception was alerted with a call list, and the appointments are now marked <span className="font-semibold">Needs reschedule</span>.
              </Alert>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                {result.affectedAppointments.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="min-w-0"><span className="block truncate font-medium text-slate-900">#{a.tokenNumber} · {a.patientName}</span><span className="block text-xs text-slate-500">{formatTime(a.slotStart)} · {a.patientPhone}</span></span>
                    <Badge tone="orange">Needs reschedule</Badge>
                  </li>
                ))}
              </ul>
              <p className="text-xs leading-relaxed text-slate-500">Nothing was cancelled automatically — patients keep their record and invoice, and can reschedule to any free slot (or reception can move them from the Appointments page).</p>
            </>
          ) : (
            <Alert tone="blue" icon={CheckCircle2} title="No existing appointments were affected">
              New bookings on this date will follow the {type === "DAY_OFF" ? "day-off" : "modified hours"} rule immediately.
            </Alert>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Create schedule change"
      description={`Dr. ${doctorName} · replaces the regular weekly sessions on one date`}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="override-form" loading={saving}>Save schedule change</Button>
        </>
      }
    >
      <form id="override-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="red" title="Schedule change not saved">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" htmlFor="override-date" required hint="Today or a future date.">
            <Input id="override-date" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <div>
            <p className="label">Change type <span className="text-rose-500">*</span></p>
            <div className="grid grid-cols-2 gap-2">
              {(["DAY_OFF", "MODIFIED_HOURS"] as OverrideType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  aria-pressed={type === t}
                  className={cn("rounded-lg border px-3 py-2 text-left text-sm font-medium transition", type === t ? "border-brand-500 bg-brand-50 text-brand-800 ring-1 ring-brand-300" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}
                >
                  {t === "DAY_OFF" ? "Full day off" : "Modified hours"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {type === "MODIFIED_HOURS" && (
          <div className="grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
            <Field label="Start time" htmlFor="override-start" required>
              <Input id="override-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
            </Field>
            <Field label="End time" htmlFor="override-end" required>
              <Input id="override-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
            </Field>
            <Field label="Slot length (min)" htmlFor="override-slot" required>
              <Input id="override-slot" type="number" min={5} max={240} step={5} value={slotMinutes} onChange={(e) => setSlotMinutes(e.target.value)} required />
            </Field>
          </div>
        )}

        <Field label="Reason" htmlFor="override-reason" required hint="Shown to affected patients and stored in the audit trail.">
          <Textarea id="override-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder={type === "DAY_OFF" ? "e.g. Emergency surgery / personal leave" : "e.g. Attending a conference — clinic only in the morning"} required />
        </Field>

        <Alert tone="amber" title="What happens when you save">
          Appointments on this date that no longer fit the new availability (every booked appointment for a full day off) are marked <span className="font-semibold">Needs reschedule</span>; those patients and reception are notified immediately, and the change is written to the audit trail. Appointments already in consultation or completed are never touched.
        </Alert>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Doctor profile & fee modal (admin)
// ---------------------------------------------------------------------------
function DoctorProfileModal({ doctor, onClose, onSaved }: { doctor: ScheduleOverview["doctor"]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { data: doctorData } = useSWR<{ doctors: DoctorItem[] }>("/api/doctors?all=1");
  const full = doctorData?.doctors.find((d) => d.id === doctor.id);

  const [specialization, setSpecialization] = useState(doctor.specialization);
  const [qualifications, setQualifications] = useState(full?.qualifications ?? "");
  const [fee, setFee] = useState(String(doctor.consultationFee));
  const [bio, setBio] = useState(full?.bio ?? "");
  const [accepting, setAccepting] = useState(doctor.isAcceptingAppointments);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (full) {
      setQualifications(full.qualifications);
      setBio(full.bio ?? "");
    }
  }, [full]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch(`/api/doctors/${doctor.id}`, {
        method: "PATCH",
        body: {
          specialization: specialization.trim(),
          qualifications: qualifications.trim(),
          consultationFee: Number(fee),
          bio: bio.trim() || null,
          isAcceptingAppointments: accepting,
        },
      });
      toast.success("Doctor profile updated. New bookings use the updated fee.");
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Profile & fee — Dr. ${doctor.fullName}`}
      description="Fee changes apply to new bookings; existing invoices keep the fee captured at booking time."
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="doctor-profile-form" loading={saving}>Save profile</Button>
        </>
      }
    >
      <form id="doctor-profile-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="red">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Specialization" htmlFor="doc-spec" required>
            <Input id="doc-spec" value={specialization} onChange={(e) => setSpecialization(e.target.value)} required />
          </Field>
          <Field label="Consultation fee (BDT)" htmlFor="doc-fee" required>
            <Input id="doc-fee" type="number" min={0} step={50} value={fee} onChange={(e) => setFee(e.target.value)} required />
          </Field>
          <Field label="Qualifications" htmlFor="doc-qual" required className="sm:col-span-2">
            <Input id="doc-qual" value={qualifications} onChange={(e) => setQualifications(e.target.value)} required placeholder="e.g. MBBS, FCPS (Internal Medicine)" />
          </Field>
          <Field label="Short bio" htmlFor="doc-bio" className="sm:col-span-2">
            <Textarea id="doc-bio" value={bio} onChange={(e) => setBio(e.target.value)} rows={3} maxLength={600} />
          </Field>
        </div>
        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 px-4 py-3 text-sm">
          <input type="checkbox" checked={accepting} onChange={(e) => setAccepting(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
          <span><span className="block font-medium text-slate-800">Accepting new appointments</span><span className="block text-xs text-slate-500">Turn off to pause online bookings (e.g. the doctor is on leave for an extended period).</span></span>
        </label>
      </form>
    </Modal>
  );
}
