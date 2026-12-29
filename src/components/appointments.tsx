"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import useSWR from "swr";
import { CalendarClock, Check, Clock, Search, UserRound, X } from "lucide-react";
import { ApiError, apiFetch, errorMessage, qs } from "@/lib/client";
import { addDays, formatDate, formatMoney, formatSlotRange, formatTime, todayDhaka } from "@/lib/format";
import type { AppointmentDetail, AvailabilityResponse, DoctorItem, InvoiceSummary, PatientListItem, PatientRef, SlotItem } from "@/lib/types";
import type { AppointmentStatus } from "@/lib/constants";
import { Alert, Button, Field, Input, Modal, Select, Spinner, Textarea, cn } from "./ui";
import { useToast } from "./toast";

// ---------------------------------------------------------------------------
// Shared slot picker (fetches /api/availability for a doctor + date)
// ---------------------------------------------------------------------------
export function SlotPicker({
  doctorId,
  date,
  selected,
  onSelect,
  disabled = false,
}: {
  doctorId: string;
  date: string;
  selected: string;
  onSelect: (startTime: string) => void;
  disabled?: boolean;
}) {
  const key = doctorId && date ? `/api/availability${qs({ doctorId, date })}` : null;
  const { data, error, isLoading, mutate } = useSWR<AvailabilityResponse>(key);

  useEffect(() => {
    // Clear a previously picked time if it is no longer available for this doctor/date.
    if (data && selected && !data.slots.some((s) => s.startTime === selected && s.available)) {
      onSelect("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!doctorId || !date) {
    return <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">Choose a doctor and date to see available slots.</p>;
  }
  if (isLoading && !data) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 py-8 text-sm text-slate-500">
        <Spinner /> Checking the doctor&apos;s schedule…
      </div>
    );
  }
  if (error) {
    return (
      <Alert tone="red" title="Could not load availability">
        {errorMessage(error)}{" "}
        <button type="button" onClick={() => void mutate()} className="font-semibold underline">
          Try again
        </button>
      </Alert>
    );
  }
  if (!data) return null;

  const availableCount = data.slots.filter((s) => s.available).length;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {data.doctor.branchName ?? "Clinic"} · {formatDate(date, "weekday")} · {formatMoney(data.doctor.consultationFee)} consultation
        </span>
        <span className={cn("font-medium", availableCount > 0 ? "text-emerald-700" : "text-rose-600")}>
          {availableCount > 0 ? `${availableCount} of ${data.slots.length} slots free` : "No slots available"}
        </span>
      </div>

      {data.override && (
        <Alert tone={data.override.type === "DAY_OFF" ? "amber" : "blue"} className="mb-3">
          {data.override.type === "DAY_OFF"
            ? `Doctor is unavailable on this date — ${data.override.reason}.`
            : `Modified hours on this date (${data.override.startTime}–${data.override.endTime}) — ${data.override.reason}.`}
        </Alert>
      )}
      {!data.doctor.isAcceptingAppointments && (
        <Alert tone="amber" className="mb-3">
          This doctor is not accepting new appointments right now. Please choose another doctor.
        </Alert>
      )}
      {!data.override && data.slots.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
          Dr. {data.doctor.fullName} has no scheduled session on {formatDate(date, "weekday")}. Please try another date.
        </p>
      )}

      {data.slots.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {data.slots.map((slot) => {
            const isSelected = selected === slot.startTime;
            return (
              <button
                key={slot.startTime}
                type="button"
                disabled={disabled || !slot.available}
                onClick={() => onSelect(slot.startTime)}
                aria-pressed={isSelected}
                title={slot.available ? `Select ${formatSlotRange(slot.slotStart, slot.slotEnd)}` : "Already booked or passed"}
                className={cn(
                  "rounded-lg border px-2 py-2.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                  isSelected
                    ? "border-brand-600 bg-brand-600 text-white shadow-sm"
                    : slot.available
                      ? "border-slate-200 bg-white text-slate-700 hover:border-brand-400 hover:bg-brand-50"
                      : "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300 line-through",
                )}
              >
                {formatTime(slot.slotStart)}
              </button>
            );
          })}
        </div>
      )}
      <p className="mt-2 text-[11px] text-slate-400">Greyed-out slots are already booked or have already passed.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Booking form (staff with patient search, or patient self-service)
// ---------------------------------------------------------------------------
export function AppointmentBookingForm({
  doctors,
  fixedPatient,
  onBooked,
  onCancel,
  submitLabel = "Confirm booking",
}: {
  doctors: DoctorItem[];
  fixedPatient?: PatientRef | null;
  onBooked: (appointment: AppointmentDetail) => void;
  onCancel?: () => void;
  submitLabel?: string;
}) {
  const today = todayDhaka();
  const [patient, setPatient] = useState<PatientRef | null>(fixedPatient ?? null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [doctorId, setDoctorId] = useState<string>(() => {
    const first = doctors.find((d) => d.isActive && d.isAcceptingAppointments) ?? doctors[0];
    return first?.id ?? "";
  });
  const [date, setDate] = useState(today);
  const [startTime, setStartTime] = useState("");
  const [complaint, setComplaint] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const searchKey = !fixedPatient && !patient && debounced.length >= 2 ? `/api/patients${qs({ q: debounced, limit: 6 })}` : null;
  const { data: searchData, isLoading: searching } = useSWR<{ items: PatientListItem[] }>(searchKey);

  const selectedDoctor = useMemo(() => doctors.find((d) => d.id === doctorId), [doctors, doctorId]);
  const availabilityKey = doctorId && date ? `/api/availability${qs({ doctorId, date })}` : null;
  const { mutate: mutateAvailability } = useSWR<AvailabilityResponse>(availabilityKey);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!fixedPatient && !patient) {
      setError("Select the patient you are booking for.");
      return;
    }
    if (!doctorId) {
      setError("Select a doctor.");
      return;
    }
    if (!startTime) {
      setError("Pick an available time slot.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<{ appointment: AppointmentDetail }>("/api/appointments", {
        method: "POST",
        body: {
          doctorId,
          date,
          startTime,
          patientId: fixedPatient ? undefined : patient?.id,
          chiefComplaint: complaint.trim() || undefined,
        },
      });
      onBooked(result.appointment);
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && (err.code === "SLOT_TAKEN" || err.code === "SLOT_UNAVAILABLE" || err.code === "CONFLICT")) {
        setStartTime("");
        void mutateAvailability();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error && (
        <Alert tone="red" title="Booking not completed">
          {error}
        </Alert>
      )}

      {/* Patient */}
      {fixedPatient ? (
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-500 ring-1 ring-slate-200">
            <UserRound className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{fixedPatient.fullName}</p>
            <p className="text-xs text-slate-500">{fixedPatient.mrn} · {fixedPatient.phone}</p>
          </div>
        </div>
      ) : patient ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-brand-700 ring-1 ring-brand-200">
              <UserRound className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{patient.fullName}</p>
              <p className="text-xs text-slate-500">{patient.mrn} · {patient.phone}</p>
            </div>
          </div>
          <button type="button" onClick={() => setPatient(null)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white hover:text-slate-900">
            <X className="h-3.5 w-3.5" /> Change
          </button>
        </div>
      ) : (
        <Field label="Patient" required hint="Search by name, phone number or MRN.">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. Rahim, 01711000001 or PT-000001" className="pl-9" autoComplete="off" />
            {searching && <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" />}
          </div>
          {debounced.length >= 2 && !patient && (
            <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              {searchData?.items?.length ? (
                <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto">
                  {searchData.items.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setPatient({ id: p.id, mrn: p.mrn, fullName: p.fullName, phone: p.phone });
                          setQuery("");
                        }}
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-slate-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-900">{p.fullName}</span>
                          <span className="block text-xs text-slate-500">{p.mrn} · {p.phone} · {p.age} yrs</span>
                        </span>
                        <span className="shrink-0 text-xs font-medium text-brand-700">Select</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : searching ? (
                <p className="px-3.5 py-3 text-sm text-slate-500">Searching…</p>
              ) : (
                <p className="px-3.5 py-3 text-sm text-slate-500">
                  No patient found. Check the spelling, or register the patient first from the Patients page.
                </p>
              )}
            </div>
          )}
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Doctor" htmlFor="booking-doctor" required>
          <Select id="booking-doctor" value={doctorId} onChange={(e) => { setDoctorId(e.target.value); setStartTime(""); }}>
            {doctors.length === 0 && <option value="">No doctors available</option>}
            {doctors.map((doc) => (
              <option key={doc.id} value={doc.id} disabled={!doc.isActive}>
                Dr. {doc.fullName} — {doc.specialization} · {doc.branchName ?? "—"} · {formatMoney(doc.consultationFee)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date" htmlFor="booking-date" required hint="Bookings open up to 60 days ahead.">
          <Input id="booking-date" type="date" value={date} min={today} max={addDays(today, 60)} onChange={(e) => { setDate(e.target.value); setStartTime(""); }} required />
        </Field>
      </div>

      <div>
        <p className="label">Time slot <span className="text-rose-500">*</span></p>
        <SlotPicker doctorId={doctorId} date={date} selected={startTime} onSelect={setStartTime} disabled={submitting} />
      </div>

      <Field label="Chief complaint / note for the doctor" htmlFor="booking-complaint" hint="Optional — helps the doctor prepare.">
        <Textarea id="booking-complaint" value={complaint} onChange={(e) => setComplaint(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Fever and sore throat for 3 days" />
      </Field>

      {selectedDoctor && startTime && date && (
        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <p className="font-medium text-slate-900">Booking summary</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
            <CalendarClock className="h-4 w-4 text-brand-600" />
            Dr. {selectedDoctor.fullName} · {formatDate(date, "weekday")} · {formatTime(`${date}T${startTime}:00+06:00`)} ·{" "}
            {selectedDoctor.branchName} · consultation fee {formatMoney(selectedDoctor.consultationFee)}
          </p>
          <p className="mt-1 text-xs text-slate-500">A consultation invoice is created automatically and a serial (token) number is assigned in booking order.</p>
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button variant="outline" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={submitting}>
          <Check className="h-4 w-4" /> {submitLabel}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Reschedule modal
// ---------------------------------------------------------------------------
export interface RescheduleTarget {
  id: string;
  doctorId: string;
  doctorName: string;
  appointmentDate: string;
  slotStart: string;
  status: AppointmentStatus;
  tokenNumber: number;
}

export function RescheduleModal({
  target,
  onClose,
  onDone,
}: {
  target: RescheduleTarget;
  onClose: () => void;
  onDone: (appointment: AppointmentDetail) => void;
}) {
  const toast = useToast();
  const today = todayDhaka();
  const [date, setDate] = useState(target.appointmentDate >= today ? target.appointmentDate : today);
  const [startTime, setStartTime] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const availabilityKey = date ? `/api/availability${qs({ doctorId: target.doctorId, date })}` : null;
  const { mutate: mutateAvailability } = useSWR<AvailabilityResponse>(availabilityKey);

  async function submit() {
    setError(null);
    if (!startTime) {
      setError("Pick a new available time slot.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<{ appointment: AppointmentDetail }>(`/api/appointments/${target.id}/reschedule`, {
        method: "POST",
        body: { date, startTime, reason: reason.trim() || undefined },
      });
      toast.success(`Rescheduled to ${formatDate(date, "weekday")} at ${formatTime(`${date}T${startTime}:00+06:00`)} · new token #${result.appointment.tokenNumber}`);
      onDone(result.appointment);
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && (err.code === "SLOT_TAKEN" || err.code === "SLOT_UNAVAILABLE")) {
        setStartTime("");
        void mutateAvailability();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Reschedule appointment"
      description={`Dr. ${target.doctorName} · currently ${formatDate(target.appointmentDate, "weekday")} at ${formatTime(target.slotStart)} (token #${target.tokenNumber})`}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>Close</Button>
          <Button onClick={() => void submit()} loading={submitting}>Confirm new time</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="red" title="Could not reschedule">{error}</Alert>}
        <Field label="New date" htmlFor="reschedule-date" required>
          <Input id="reschedule-date" type="date" value={date} min={today} max={addDays(today, 60)} onChange={(e) => { setDate(e.target.value); setStartTime(""); }} />
        </Field>
        <SlotPicker doctorId={target.doctorId} date={date} selected={startTime} onSelect={setStartTime} disabled={submitting} />
        <Field label="Reason (optional)" htmlFor="reschedule-reason" hint="Recorded in the audit trail and shared with the doctor.">
          <Input id="reschedule-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Patient requested a later time" />
        </Field>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Cancel appointment modal
// ---------------------------------------------------------------------------
export interface CancelTarget {
  id: string;
  doctorName: string;
  appointmentDate: string;
  slotStart: string;
  tokenNumber: number;
  invoice?: InvoiceSummary | null;
}

export function CancelAppointmentModal({
  target,
  onClose,
  onDone,
}: {
  target: CancelTarget;
  onClose: () => void;
  onDone: (result: { refundableAmount: number }) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const paid = target.invoice?.paidAmount ?? 0;

  async function submit() {
    setError(null);
    if (reason.trim().length < 2) {
      setError("Please provide a short reason for cancelling.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<{ refundableAmount: number }>(`/api/appointments/${target.id}/cancel`, {
        method: "POST",
        body: { reason: reason.trim() },
      });
      toast.success(result.refundableAmount > 0 ? `Appointment cancelled. ${formatMoney(result.refundableAmount)} is refundable at reception.` : "Appointment cancelled.");
      onDone(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Cancel appointment"
      description={`Dr. ${target.doctorName} · ${formatDate(target.appointmentDate, "weekday")} at ${formatTime(target.slotStart)} · token #${target.tokenNumber}`}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>Keep appointment</Button>
          <Button variant="danger" onClick={() => void submit()} loading={submitting}>Cancel appointment</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="red">{error}</Alert>}
        {paid > 0 && (
          <Alert tone="amber" title={`${formatMoney(paid)} has already been paid`}>
            Cancelling releases the slot. The paid amount becomes refundable — issue the refund from the invoice at reception.
          </Alert>
        )}
        <Field label="Reason for cancelling" htmlFor="cancel-reason" required>
          <Textarea id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} placeholder="e.g. Patient is feeling better / schedule conflict" />
        </Field>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Complete consultation modal
// ---------------------------------------------------------------------------
export interface CompleteTarget {
  id: string;
  tokenNumber: number;
  patientName: string;
  patientMrn?: string;
}

export function CompleteConsultationModal({
  target,
  onClose,
  onDone,
}: {
  target: CompleteTarget;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const today = todayDhaka();
  const [notes, setNotes] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setError(null);
    if (notes.trim().length < 3) {
      setError("Consultation notes are required.");
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch(`/api/appointments/${target.id}/complete`, {
        method: "POST",
        body: { consultationNotes: notes.trim(), diagnosis: diagnosis.trim() || undefined, followUpDate: followUpDate || undefined },
      });
      toast.success(`Consultation completed for token #${target.tokenNumber}. The doctor can call the next patient.`);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Complete consultation"
      description={`Token #${target.tokenNumber} · ${target.patientName}${target.patientMrn ? ` · ${target.patientMrn}` : ""}`}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>Close</Button>
          <Button variant="success" onClick={() => void submit()} loading={submitting}>
            <Check className="h-4 w-4" /> Complete consultation
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="red">{error}</Alert>}
        <Field label="Consultation notes" htmlFor="complete-notes" required hint="Saved to the patient's visit record and visible in their portal.">
          <Textarea id="complete-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} maxLength={5000} placeholder="Symptoms, examination findings, advice…" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Diagnosis" htmlFor="complete-diagnosis">
            <Input id="complete-diagnosis" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} maxLength={1000} placeholder="e.g. Acute pharyngitis" />
          </Field>
          <Field label="Follow-up date" htmlFor="complete-followup">
            <Input id="complete-followup" type="date" value={followUpDate} min={today} onChange={(e) => setFollowUpDate(e.target.value)} />
          </Field>
        </div>
        <p className="flex items-start gap-2 text-xs text-slate-500">
          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Completing frees the doctor to call the next patient in the queue. Need lab tests? Order them from the Diagnostics page while the consultation is still in progress.
        </p>
      </div>
    </Modal>
  );
}

export type { SlotItem };
