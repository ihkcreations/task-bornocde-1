"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { CalendarDays, CalendarPlus, Clock3, FileText, FlaskConical, MapPin, Stethoscope, X } from "lucide-react";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast";
import { AppointmentBookingForm, CancelAppointmentModal, RescheduleModal, type CancelTarget, type RescheduleTarget } from "@/components/appointments";
import {
  Alert,
  AppointmentStatusBadge,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  InvoiceStatusBadge,
  LabStatusBadge,
  LoadingBlock,
  Modal,
  PageHeader,
  cn,
} from "@/components/ui";
import { errorMessage } from "@/lib/client";
import { formatDate, formatDateTime, formatMoney, formatSlotRange, formatTime, todayDhaka, weekdayShort } from "@/lib/format";
import type { AppointmentDetail, AppointmentRow, DoctorItem, PatientDetail } from "@/lib/types";

const UPCOMING_STATUSES = ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION", "NEEDS_RESCHEDULE"];

export function PortalAppointments() {
  const user = useSession();
  const toast = useToast();
  const today = todayDhaka();
  const { data, error, isLoading, mutate } = useSWR<{ items: AppointmentRow[] }>("/api/appointments", { refreshInterval: 20000 });
  const { data: doctorData } = useSWR<{ doctors: DoctorItem[] }>("/api/doctors");
  const { data: patientData } = useSWR<{ patient: PatientDetail }>(user.patientId ? `/api/patients/${user.patientId}` : null);

  const [bookingOpen, setBookingOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<RescheduleTarget | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancelTarget | null>(null);
  const [summaryId, setSummaryId] = useState<string | null>(null);

  const doctors = useMemo(() => (doctorData?.doctors ?? []).filter((d) => d.isActive), [doctorData]);
  const items = data?.items ?? [];
  const upcoming = useMemo(() => items.filter((a) => UPCOMING_STATUSES.includes(a.status)).sort((a, b) => new Date(a.slotStart).getTime() - new Date(b.slotStart).getTime()), [items]);
  const past = useMemo(() => items.filter((a) => !UPCOMING_STATUSES.includes(a.status)).sort((a, b) => new Date(b.slotStart).getTime() - new Date(a.slotStart).getTime()), [items]);
  const patient = patientData?.patient;

  return (
    <div>
      <PageHeader
        title="My appointments"
        description="Book a new visit, reschedule or cancel. Slots update live from each doctor's schedule — if someone else takes a slot first you'll be asked to choose another."
        actions={
          <Button onClick={() => setBookingOpen((v) => !v)} variant={bookingOpen ? "outline" : "primary"}>
            {bookingOpen ? <><X className="h-4 w-4" /> Close booking form</> : <><CalendarPlus className="h-4 w-4" /> Book new appointment</>}
          </Button>
        }
      />

      {bookingOpen && (
        <Card className="mb-6">
          <CardHeader title="Book a new appointment" subtitle="Choose a doctor, a date and a free slot. A consultation invoice and your serial number are created automatically." />
          <div className="p-5">
            {patient ? (
              <AppointmentBookingForm
                doctors={doctors}
                fixedPatient={{ id: patient.id, mrn: patient.mrn, fullName: patient.fullName, phone: patient.phone }}
                submitLabel="Book appointment"
                onCancel={() => setBookingOpen(false)}
                onBooked={(appointment) => {
                  toast.success(`Booked with Dr. ${appointment.doctor.fullName} · ${formatDate(appointment.appointmentDate, "weekday")} at ${formatSlotRange(appointment.slotStart, appointment.slotEnd)} · token #${appointment.tokenNumber}`);
                  setBookingOpen(false);
                  void mutate();
                }}
              />
            ) : (
              <LoadingBlock label="Loading your details…" />
            )}
          </div>
        </Card>
      )}

      {error && !data && <Alert tone="red" title="Could not load your appointments">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button></Alert>}

      {isLoading && !data ? (
        <LoadingBlock label="Loading your appointments…" />
      ) : (
        <>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">Upcoming &amp; active ({upcoming.length})</h2>
          {upcoming.length === 0 ? (
            <Card className="mb-8">
              <EmptyState
                icon={CalendarDays}
                title="No upcoming appointments"
                description="Pick a doctor and a convenient slot — most consultants have morning and evening sessions every day."
                action={!bookingOpen ? <Button onClick={() => setBookingOpen(true)}><CalendarPlus className="h-4 w-4" /> Book appointment</Button> : undefined}
              />
            </Card>
          ) : (
            <div className="mb-8 space-y-4">
              {upcoming.map((a) => {
                const d = new Date(`${a.appointmentDate}T00:00:00Z`);
                const isToday = a.appointmentDate === today;
                const canChange = ["SCHEDULED", "CHECKED_IN", "NEEDS_RESCHEDULE"].includes(a.status);
                return (
                  <Card key={a.id} className={cn("overflow-hidden", a.status === "NEEDS_RESCHEDULE" && "border-orange-300", isToday && a.status !== "NEEDS_RESCHEDULE" && "border-brand-300")}>
                    <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-4">
                        <div className={cn("flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border text-center", isToday ? "border-brand-200 bg-brand-50 text-brand-800" : "border-slate-200 bg-slate-50 text-slate-700")}>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{weekdayShort(d.getUTCDay())}</span>
                          <span className="text-2xl font-semibold leading-none tracking-tight">{d.getUTCDate()}</span>
                          <span className="text-[10px] font-medium text-slate-500">{formatDate(a.appointmentDate).split(" ").slice(1).join(" ")}</span>
                        </div>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
                            Dr. {a.doctor.fullName}
                            {isToday && <Badge tone="brand">Today</Badge>}
                          </p>
                          <p className="text-sm text-slate-500">{a.doctor.specialization} · {a.branch.name}</p>
                          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
                            <span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4 text-slate-400" /> {formatDate(a.appointmentDate, "weekday")} · {formatSlotRange(a.slotStart, a.slotEnd)}</span>
                            <span className="inline-flex items-center gap-1.5 font-semibold text-brand-700">Token #{a.tokenNumber}</span>
                          </p>
                          {a.chiefComplaint && <p className="mt-1 text-xs text-slate-500">Note: {a.chiefComplaint}</p>}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                        <AppointmentStatusBadge status={a.status} />
                        {a.invoice && a.status !== "CANCELLED" && (
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <InvoiceStatusBadge status={a.invoice.status} />
                            {a.invoice.balanceDue > 0 && a.invoice.status !== "CANCELLED" && <span className="font-medium text-rose-600">{formatMoney(a.invoice.balanceDue)} due</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    {a.status === "NEEDS_RESCHEDULE" && (
                      <div className="border-t border-orange-200 bg-orange-50 px-5 py-3 text-sm text-orange-900">
                        <span className="font-semibold">Your appointment needs a new time.</span> {a.needsRescheduleReason ?? "The doctor's schedule changed."} Please choose another available slot — your invoice and record are kept.
                      </div>
                    )}
                    {a.status === "IN_CONSULTATION" && (
                      <div className="border-t border-violet-200 bg-violet-50 px-5 py-3 text-sm text-violet-900">
                        <span className="font-semibold">It&apos;s your turn now!</span> Please proceed to Dr. {a.doctor.fullName}&apos;s room.{" "}
                        <Link href="/portal" className="font-semibold underline">Open the live view →</Link>
                      </div>
                    )}
                    {a.status === "CHECKED_IN" && isToday && (
                      <div className="border-t border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
                        You&apos;re checked in.{" "}
                        <Link href="/portal" className="font-semibold underline">Watch your live position on the overview →</Link>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
                      {canChange && (
                        <>
                          <Button
                            size="sm"
                            variant={a.status === "NEEDS_RESCHEDULE" ? "primary" : "outline"}
                            onClick={() => setRescheduleTarget({ id: a.id, doctorId: a.doctor.id, doctorName: a.doctor.fullName, appointmentDate: a.appointmentDate, slotStart: a.slotStart, status: a.status, tokenNumber: a.tokenNumber })}
                          >
                            {a.status === "NEEDS_RESCHEDULE" ? "Choose a new slot" : "Reschedule"}
                          </Button>
                          <Button size="sm" variant="dangerOutline" onClick={() => setCancelTarget({ id: a.id, doctorName: a.doctor.fullName, appointmentDate: a.appointmentDate, slotStart: a.slotStart, tokenNumber: a.tokenNumber, invoice: a.invoice })}>
                            Cancel
                          </Button>
                        </>
                      )}
                      {a.status === "IN_CONSULTATION" && (
                        <Link href="/portal" className="text-sm font-medium text-brand-700 hover:underline">Open live queue view →</Link>
                      )}
                      <span className="ml-auto text-xs text-slate-400">Booked {formatDate(a.createdAt.slice(0, 10))}</span>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">Past appointments ({past.length})</h2>
          {past.length === 0 ? (
            <Card><EmptyState icon={FileText} title="No past appointments yet" description="Completed and cancelled visits will be listed here." /></Card>
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-slate-100">
                {past.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">Dr. {a.doctor.fullName} <span className="font-normal text-slate-500">· {a.doctor.specialization}</span></p>
                      <p className="text-xs text-slate-500">{formatDate(a.appointmentDate, "weekday")} · {formatSlotRange(a.slotStart, a.slotEnd)} · {a.branch.name.replace("MediFlow ", "")} · token #{a.tokenNumber}</p>
                      {a.cancellationReason && a.status !== "NO_SHOW" && <p className="mt-0.5 text-xs text-slate-400">Reason: {a.cancellationReason}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {a.invoice && <InvoiceStatusBadge status={a.invoice.status} />}
                      <AppointmentStatusBadge status={a.status} />
                      {a.status === "COMPLETED" && (
                        <Button size="sm" variant="outline" onClick={() => setSummaryId(a.id)}>Summary</Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {rescheduleTarget && (
        <RescheduleModal
          target={rescheduleTarget}
          onClose={() => setRescheduleTarget(null)}
          onDone={() => {
            setRescheduleTarget(null);
            void mutate();
          }}
        />
      )}
      {cancelTarget && (
        <CancelAppointmentModal
          target={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onDone={() => {
            setCancelTarget(null);
            void mutate();
          }}
        />
      )}
      {summaryId && <AppointmentSummaryModal id={summaryId} onClose={() => setSummaryId(null)} />}
    </div>
  );
}

function AppointmentSummaryModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error, isLoading } = useSWR<{ appointment: AppointmentDetail }>(`/api/appointments/${id}`);
  const a = data?.appointment;
  return (
    <Modal open onClose={onClose} title="Consultation summary" description={a ? `Dr. ${a.doctor.fullName} · ${formatDate(a.appointmentDate, "weekday")} · ${formatSlotRange(a.slotStart, a.slotEnd)}` : "Loading…"} size="lg">
      {isLoading && !a ? (
        <LoadingBlock />
      ) : error || !a ? (
        <Alert tone="red">{errorMessage(error)}</Alert>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <AppointmentStatusBadge status={a.status} />
            <Badge tone="slate">{a.branch.name}</Badge>
            <span className="text-xs text-slate-500">Token #{a.tokenNumber} · {a.doctor.specialization}</span>
          </div>
          {a.diagnosis && (
            <div><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Diagnosis</p><p className="mt-1 text-sm font-semibold text-slate-900">{a.diagnosis}</p></div>
          )}
          {a.consultationNotes ? (
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Doctor&apos;s notes</p>
              <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">{a.consultationNotes}</p>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No consultation notes were recorded for this visit.</p>
          )}
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 px-3.5 py-2.5"><dt className="text-xs text-slate-500">Started</dt><dd className="mt-0.5 font-medium text-slate-900">{formatTime(a.consultationStartedAt)}</dd></div>
            <div className="rounded-xl border border-slate-200 px-3.5 py-2.5"><dt className="text-xs text-slate-500">Completed</dt><dd className="mt-0.5 font-medium text-slate-900">{formatTime(a.completedAt)}</dd></div>
            <div className="rounded-xl border border-slate-200 px-3.5 py-2.5"><dt className="text-xs text-slate-500">Follow-up advised</dt><dd className="mt-0.5 font-medium text-slate-900">{a.followUpDate ? formatDate(a.followUpDate, "weekday") : "Not required"}</dd></div>
          </dl>
          {(a.labOrders.length > 0 || a.invoice) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {a.labOrders.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Lab tests from this visit</p>
                  <ul className="space-y-2">
                    {a.labOrders.map((o) => (
                      <li key={o.id} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800"><FlaskConical className="h-3.5 w-3.5 text-slate-400" /> {o.orderNumber}</span>
                          <LabStatusBadge status={o.status} />
                        </div>
                        <p className="mt-1 text-xs text-slate-500">{o.tests.join(", ")}</p>
                        {o.status === "RELEASED" && <Link href={`/portal/reports/${o.id}`} className="mt-1 inline-block text-xs font-semibold text-brand-700 hover:underline">View report →</Link>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {a.invoice && (
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Invoice</p>
                  <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2"><span className="font-medium text-slate-900">{a.invoice.invoiceNumber}</span><InvoiceStatusBadge status={a.invoice.status} /></div>
                    <p className="mt-1 text-xs text-slate-500">Total {formatMoney(a.invoice.total)} · Paid {formatMoney(a.invoice.paidAmount)}{a.invoice.balanceDue > 0 && a.invoice.status !== "CANCELLED" ? ` · Due ${formatMoney(a.invoice.balanceDue)}` : ""}</p>
                    <Link href={`/portal/invoices/${a.invoice.id}`} className="mt-1 inline-block text-xs font-semibold text-brand-700 hover:underline">View invoice &amp; receipts →</Link>
                  </div>
                </div>
              )}
            </div>
          )}
          <p className="text-xs text-slate-400">Completed {formatDateTime(a.completedAt)} · {a.branch.name} · {a.branch.phone}</p>
        </div>
      )}
    </Modal>
  );
}

void MapPin;
void Stethoscope;
