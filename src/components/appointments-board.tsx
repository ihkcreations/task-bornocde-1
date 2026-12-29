"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  FlaskConical,
  ListOrdered,
  Plus,
  XCircle,
} from "lucide-react";
import { useSession } from "@/components/session-context";
import {
  Alert,
  AppointmentStatusBadge,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  InvoiceStatusBadge,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  cn,
} from "@/components/ui";
import { AppointmentBookingForm, CancelAppointmentModal, CompleteConsultationModal, RescheduleModal, type CancelTarget, type CompleteTarget, type RescheduleTarget } from "@/components/appointments";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage, qs } from "@/lib/client";
import { addDays, formatDate, formatDateTime, formatMoney, formatSlotRange, formatTime, todayDhaka } from "@/lib/format";
import { APPOINTMENT_STATUSES, APPOINTMENT_STATUS_LABELS, type AppointmentStatus } from "@/lib/constants";
import type { AppointmentDetail, AppointmentRow, BranchItem, DoctorItem } from "@/lib/types";

const FILTER_ORDER: (AppointmentStatus | "ALL")[] = ["ALL", "SCHEDULED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED", "NEEDS_RESCHEDULE", "CANCELLED", "NO_SHOW"];

export function AppointmentsBoard({ initialDate, initialStatus, initialDoctorId }: { initialDate?: string; initialStatus?: string; initialDoctorId?: string }) {
  const user = useSession();
  const toast = useToast();
  const today = todayDhaka();
  const isDoctor = user.role === "DOCTOR";
  const isAdmin = user.role === "ADMIN";
  const canManage = user.role === "ADMIN" || user.role === "RECEPTIONIST";

  const [date, setDate] = useState(initialDate ?? today);
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus && (APPOINTMENT_STATUSES as readonly string[]).includes(initialStatus) ? initialStatus : "ALL");
  const [doctorFilter, setDoctorFilter] = useState(initialDoctorId ?? "");
  const [branchFilter, setBranchFilter] = useState("");
  const [search, setSearch] = useState("");

  const [bookingOpen, setBookingOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<RescheduleTarget | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancelTarget | null>(null);
  const [completeTarget, setCompleteTarget] = useState<CompleteTarget | null>(null);
  const [noShowTarget, setNoShowTarget] = useState<AppointmentRow | null>(null);
  const [noShowBusy, setNoShowBusy] = useState(false);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const { data: doctorData } = useSWR<{ doctors: DoctorItem[] }>("/api/doctors");
  const { data: branchData } = useSWR<{ branches: BranchItem[] }>(isAdmin ? "/api/branches" : null);

  const eligibleDoctors = useMemo(() => {
    const all = (doctorData?.doctors ?? []).filter((d) => d.isActive);
    if (isDoctor) return all.filter((d) => d.id === user.doctorId);
    if (isAdmin) return branchFilter ? all.filter((d) => d.branchId === branchFilter) : all;
    return all.filter((d) => d.branchId === user.branchId);
  }, [doctorData, isDoctor, isAdmin, branchFilter, user.doctorId, user.branchId]);

  const key = `/api/appointments${qs({ date, doctorId: isDoctor ? undefined : doctorFilter || undefined, branchId: isAdmin && !doctorFilter ? branchFilter || undefined : undefined, limit: 300 })}`;
  const { data, error, isLoading, isValidating, mutate } = useSWR<{ items: AppointmentRow[] }>(key, { refreshInterval: 15000 });

  const allItems = data?.items ?? [];
  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: allItems.length };
    for (const status of APPOINTMENT_STATUSES) map[status] = 0;
    for (const item of allItems) map[item.status] = (map[item.status] ?? 0) + 1;
    return map;
  }, [allItems]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (q) {
        const haystack = `${item.patient.fullName} ${item.patient.mrn} ${item.patient.phone} ${item.doctor.fullName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [allItems, statusFilter, search]);

  async function checkIn(appointment: AppointmentRow) {
    setCheckingInId(appointment.id);
    try {
      await apiFetch(`/api/appointments/${appointment.id}/check-in`, { method: "POST" });
      toast.success(`${appointment.patient.fullName} checked in · token #${appointment.tokenNumber}`);
      void mutate();
    } catch (err) {
      toast.error(errorMessage(err));
      void mutate();
    } finally {
      setCheckingInId(null);
    }
  }

  async function markNoShow() {
    if (!noShowTarget) return;
    setNoShowBusy(true);
    try {
      await apiFetch(`/api/appointments/${noShowTarget.id}/no-show`, { method: "POST", body: {} });
      toast.success(`${noShowTarget.patient.fullName} marked as no-show.`);
      setNoShowTarget(null);
      void mutate();
    } catch (err) {
      toast.error(errorMessage(err));
      void mutate();
    } finally {
      setNoShowBusy(false);
    }
  }

  function openReschedule(row: AppointmentRow) {
    setRescheduleTarget({ id: row.id, doctorId: row.doctor.id, doctorName: row.doctor.fullName, appointmentDate: row.appointmentDate, slotStart: row.slotStart, status: row.status, tokenNumber: row.tokenNumber });
  }
  function openCancel(row: AppointmentRow) {
    setCancelTarget({ id: row.id, doctorName: row.doctor.fullName, appointmentDate: row.appointmentDate, slotStart: row.slotStart, tokenNumber: row.tokenNumber, invoice: row.invoice });
  }

  const dateLabel = date === today ? `Today · ${formatDate(date, "weekday")}` : formatDate(date, "weekday");

  return (
    <div>
      <PageHeader
        title={isDoctor ? "My appointments" : "Appointments"}
        description={isDoctor ? "Your booked, checked-in and completed patients by day." : "Book, check in, reschedule and cancel appointments. The list refreshes automatically."}
        actions={
          canManage ? (
            <Button onClick={() => setBookingOpen(true)}>
              <CalendarPlus className="h-4 w-4" /> Book appointment
            </Button>
          ) : (
            <Link href="/queue" className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800">
              <ListOrdered className="h-4 w-4" /> Open live queue
            </Link>
          )
        }
      />

      {/* Date navigation & filters */}
      <Card className="mb-5 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="icon" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></Button>
            <Input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" aria-label="Appointment date" />
            <Button variant="outline" size="icon" onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><ChevronRight className="h-4 w-4" /></Button>
            <Button variant={date === today ? "secondary" : "outline"} size="sm" onClick={() => setDate(today)}>Today</Button>
            <span className="ml-1 text-sm font-medium text-slate-700">{dateLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <Select value={branchFilter} onChange={(e) => { setBranchFilter(e.target.value); setDoctorFilter(""); }} className="w-44" aria-label="Filter by branch">
                <option value="">All branches</option>
                {(branchData?.branches ?? []).map((b) => <option key={b.id} value={b.id}>{b.name.replace("MediFlow ", "")}</option>)}
              </Select>
            )}
            {!isDoctor && (
              <Select value={doctorFilter} onChange={(e) => setDoctorFilter(e.target.value)} className="w-56" aria-label="Filter by doctor">
                <option value="">All doctors</option>
                {eligibleDoctors.map((d) => <option key={d.id} value={d.id}>Dr. {d.fullName} — {d.specialization}</option>)}
              </Select>
            )}
            <div className="relative">
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search patient, MRN, phone…" className="w-56" aria-label="Search appointments" />
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3.5">
          {FILTER_ORDER.map((status) => {
            const active = statusFilter === status;
            const count = counts[status] ?? 0;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition", active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}
              >
                {status === "ALL" ? "All" : APPOINTMENT_STATUS_LABELS[status]}
                <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold", active ? "bg-white/20 text-white" : "bg-white text-slate-500")}>{count}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {error && !data && (
        <Alert tone="red" title="Could not load appointments">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button></Alert>
      )}

      <Card className="overflow-hidden">
        {isLoading && !data ? (
          <LoadingBlock label="Loading appointments…" />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title={allItems.length === 0 ? `No appointments on ${formatDate(date, "weekday")}` : "No appointments match these filters"}
            description={allItems.length === 0 ? (canManage ? "Book a patient or pick another date." : "Pick another date to see the list.") : "Try clearing the status filter or search."}
            action={canManage && allItems.length === 0 ? <Button onClick={() => setBookingOpen(true)}><Plus className="h-4 w-4" /> Book appointment</Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="th">Token</th>
                  <th className="th">Time</th>
                  <th className="th">Patient</th>
                  {!isDoctor && <th className="th">Doctor</th>}
                  {isAdmin && <th className="th">Branch</th>}
                  <th className="th">Status</th>
                  <th className="th">Invoice</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((row) => {
                  const canCheckIn = canManage && row.status === "SCHEDULED" && date === today;
                  const canReschedule = (canManage || (isDoctor && row.doctor.id === user.doctorId)) ? ["SCHEDULED", "CHECKED_IN", "NEEDS_RESCHEDULE"].includes(row.status) : false;
                  const canCancel = canManage && ["SCHEDULED", "CHECKED_IN", "NEEDS_RESCHEDULE"].includes(row.status);
                  const canNoShow = canManage && date === today && ["SCHEDULED", "CHECKED_IN"].includes(row.status);
                  const canComplete = isDoctor && row.status === "IN_CONSULTATION" && row.doctor.id === user.doctorId;
                  return (
                    <tr key={row.id} className={cn("align-top hover:bg-slate-50/60", row.status === "NEEDS_RESCHEDULE" && "bg-orange-50/40")}>
                      <td className="td font-semibold text-slate-900">#{row.tokenNumber}</td>
                      <td className="td whitespace-nowrap">
                        <p className="font-medium text-slate-800">{formatSlotRange(row.slotStart, row.slotEnd)}</p>
                        {row.checkedInAt && <p className="text-xs text-slate-500">Checked in {formatTime(row.checkedInAt)}</p>}
                      </td>
                      <td className="td">
                        <Link href={`/patients/${row.patient.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{row.patient.fullName}</Link>
                        <p className="text-xs text-slate-500">{row.patient.mrn} · {row.patient.phone}</p>
                        {row.chiefComplaint && <p className="mt-0.5 max-w-[14rem] truncate text-xs text-slate-400" title={row.chiefComplaint}>{row.chiefComplaint}</p>}
                      </td>
                      {!isDoctor && (
                        <td className="td">
                          <p className="font-medium text-slate-800">Dr. {row.doctor.fullName}</p>
                          <p className="text-xs text-slate-500">{row.doctor.specialization}</p>
                        </td>
                      )}
                      {isAdmin && <td className="td text-xs text-slate-600">{row.branch.name.replace("MediFlow ", "")}</td>}
                      <td className="td">
                        <AppointmentStatusBadge status={row.status} />
                        {row.status === "NEEDS_RESCHEDULE" && row.needsRescheduleReason && <p className="mt-1 max-w-[13rem] text-xs leading-snug text-orange-800">{row.needsRescheduleReason}</p>}
                        {row.status === "CANCELLED" && row.cancellationReason && <p className="mt-1 max-w-[13rem] text-xs leading-snug text-slate-500">{row.cancellationReason}</p>}
                      </td>
                      <td className="td">
                        {row.invoice ? (
                          <div className="space-y-1">
                            <InvoiceStatusBadge status={row.invoice.status} />
                            {row.invoice.balanceDue > 0 && row.invoice.status !== "CANCELLED" && <p className="text-xs font-medium text-rose-600">Due {formatMoney(row.invoice.balanceDue)}</p>}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="td">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {canCheckIn && (
                            <Button size="sm" loading={checkingInId === row.id} onClick={() => void checkIn(row)}>
                              <CheckCircle2 className="h-3.5 w-3.5" /> Check in
                            </Button>
                          )}
                          {canComplete && (
                            <Button size="sm" variant="success" onClick={() => setCompleteTarget({ id: row.id, tokenNumber: row.tokenNumber, patientName: row.patient.fullName, patientMrn: row.patient.mrn })}>
                              Complete
                            </Button>
                          )}
                          {row.status === "IN_CONSULTATION" && !isDoctor && (
                            <Link href="/queue" className="inline-flex h-8 items-center gap-1 rounded-lg bg-violet-50 px-2.5 text-xs font-medium text-violet-700 hover:bg-violet-100">
                              <ListOrdered className="h-3.5 w-3.5" /> In room
                            </Link>
                          )}
                          {(row.status === "CHECKED_IN" || row.status === "IN_CONSULTATION") && (
                            <Link href="/queue" className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100">
                              Queue
                            </Link>
                          )}
                          {canReschedule && (
                            <Button size="sm" variant={row.status === "NEEDS_RESCHEDULE" ? "primary" : "outline"} onClick={() => openReschedule(row)}>Reschedule</Button>
                          )}
                          {canCancel && (
                            <Button size="sm" variant="dangerOutline" onClick={() => openCancel(row)}>Cancel</Button>
                          )}
                          {canNoShow && (
                            <Button size="sm" variant="ghost" onClick={() => setNoShowTarget(row)}>No-show</Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setDetailId(row.id)} aria-label={`View details for ${row.patient.fullName}`}>
                            Details
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            <span>Showing {visible.length} of {allItems.length} appointments on {formatDate(date)}</span>
            <span>{isValidating ? "Refreshing…" : "Auto-refreshes every 15s"}</span>
          </div>
        )}
      </Card>

      {/* Book appointment modal */}
      {bookingOpen && (
        <Modal open onClose={() => setBookingOpen(false)} title="Book an appointment" description="Slots are checked against the doctor's live schedule. Conflicts are rejected on the server." size="lg">
          <AppointmentBookingForm
            doctors={eligibleDoctors}
            onCancel={() => setBookingOpen(false)}
            onBooked={(appointment) => {
              toast.success(`Booked ${appointment.patient.fullName} with Dr. ${appointment.doctor.fullName} · ${formatDate(appointment.appointmentDate, "weekday")} at ${formatTime(appointment.slotStart)} · token #${appointment.tokenNumber}`);
              setBookingOpen(false);
              setDate(appointment.appointmentDate);
              void mutate();
            }}
          />
        </Modal>
      )}

      {rescheduleTarget && (
        <RescheduleModal
          target={rescheduleTarget}
          onClose={() => setRescheduleTarget(null)}
          onDone={(appointment) => {
            setRescheduleTarget(null);
            setDate(appointment.appointmentDate);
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
      {completeTarget && (
        <CompleteConsultationModal
          target={completeTarget}
          onClose={() => setCompleteTarget(null)}
          onDone={() => {
            setCompleteTarget(null);
            void mutate();
          }}
        />
      )}
      {noShowTarget && (
        <Modal
          open
          onClose={() => setNoShowTarget(null)}
          title="Mark as no-show?"
          description={`${noShowTarget.patient.fullName} · token #${noShowTarget.tokenNumber} · ${formatSlotRange(noShowTarget.slotStart, noShowTarget.slotEnd)}`}
          size="sm"
          footer={
            <>
              <Button variant="outline" onClick={() => setNoShowTarget(null)} disabled={noShowBusy}>Back</Button>
              <Button variant="danger" loading={noShowBusy} onClick={() => void markNoShow()}>Mark no-show</Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">The patient will be notified and the appointment will be closed as a no-show. This is recorded in the audit trail and cannot be undone.</p>
        </Modal>
      )}
      {detailId && <AppointmentDetailModal id={detailId} onClose={() => setDetailId(null)} />}
    </div>
  );
}

function AppointmentDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const user = useSession();
  const today = todayDhaka();
  const { data, error, isLoading } = useSWR<{ appointment: AppointmentDetail }>(`/api/appointments/${id}`);
  const appointment = data?.appointment;
  const canSeeInvoiceLink = user.role === "ADMIN" || user.role === "RECEPTIONIST";

  return (
    <Modal open onClose={onClose} title="Appointment details" description={appointment ? `Token #${appointment.tokenNumber} · ${formatDate(appointment.appointmentDate, "weekday")} · ${formatSlotRange(appointment.slotStart, appointment.slotEnd)}` : "Loading…"} size="lg">
      {isLoading && !appointment ? (
        <LoadingBlock />
      ) : error || !appointment ? (
        <Alert tone="red">{errorMessage(error)}</Alert>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <AppointmentStatusBadge status={appointment.status} />
            <Badge tone="slate">{appointment.branch.name}</Badge>
            {appointment.bookedBy && <span className="text-xs text-slate-500">Booked by {appointment.bookedBy.fullName}</span>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Patient</p>
              <p className="mt-1.5 text-sm font-semibold text-slate-900">{appointment.patient.fullName}</p>
              <p className="text-xs text-slate-500">{appointment.patient.mrn} · {appointment.patient.phone}</p>
              <p className="mt-1 text-xs text-slate-500">{appointment.patient.gender} · DOB {formatDate(appointment.patient.dateOfBirth)}{appointment.patient.bloodGroup ? ` · ${appointment.patient.bloodGroup}` : ""}</p>
              {appointment.patient.allergies && <p className="mt-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700">Allergies: {appointment.patient.allergies}</p>}
              <Link href={`/patients/${appointment.patient.id}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Open patient record <ExternalLink className="h-3 w-3" /></Link>
            </div>
            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Doctor</p>
              <p className="mt-1.5 text-sm font-semibold text-slate-900">Dr. {appointment.doctor.fullName}</p>
              <p className="text-xs text-slate-500">{appointment.doctor.specialization} · {appointment.doctor.qualifications}</p>
              <p className="mt-1 text-xs text-slate-500">Consultation fee {formatMoney(appointment.doctor.consultationFee)}</p>
              <p className="mt-2 text-xs text-slate-500">{appointment.branch.address}<br />{appointment.branch.phone}</p>
            </div>
          </div>

          {appointment.chiefComplaint && (
            <div><p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Chief complaint</p><p className="mt-1 text-sm text-slate-700">{appointment.chiefComplaint}</p></div>
          )}
          {appointment.needsRescheduleReason && (
            <Alert tone="amber" title="Needs rescheduling">{appointment.needsRescheduleReason}</Alert>
          )}
          {appointment.cancellationReason && (
            <Alert tone="red" title={appointment.status === "NO_SHOW" ? "Marked as no-show" : "Cancellation reason"}>
              {appointment.cancellationReason}{appointment.cancelledBy ? ` — by ${appointment.cancelledBy.fullName}` : ""}{appointment.cancelledAt ? ` (${formatDateTime(appointment.cancelledAt)})` : ""}
            </Alert>
          )}

          {(appointment.consultationNotes || appointment.diagnosis || appointment.followUpDate) && (
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Consultation outcome</p>
              {appointment.diagnosis && <p className="mt-1.5 text-sm font-medium text-slate-900">Diagnosis: {appointment.diagnosis}</p>}
              {appointment.consultationNotes && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">{appointment.consultationNotes}</p>}
              {appointment.followUpDate && <p className="mt-2 text-xs font-medium text-brand-700">Follow-up advised: {formatDate(appointment.followUpDate, "weekday")}</p>}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">Consultation invoice</p>
              {appointment.invoice ? (
                <div className="rounded-xl border border-slate-200 p-3.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{appointment.invoice.invoiceNumber}</span>
                    <InvoiceStatusBadge status={appointment.invoice.status} />
                  </div>
                  <dl className="mt-2 space-y-1 text-xs text-slate-600">
                    <div className="flex justify-between"><dt>Total</dt><dd>{formatMoney(appointment.invoice.total)}</dd></div>
                    <div className="flex justify-between"><dt>Paid</dt><dd>{formatMoney(appointment.invoice.paidAmount)}</dd></div>
                    {appointment.invoice.balanceDue > 0 && appointment.invoice.status !== "CANCELLED" && <div className="flex justify-between font-semibold text-rose-600"><dt>Balance due</dt><dd>{formatMoney(appointment.invoice.balanceDue)}</dd></div>}
                  </dl>
                  {canSeeInvoiceLink && <Link href={`/invoices/${appointment.invoice.id}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Open invoice & payments <ExternalLink className="h-3 w-3" /></Link>}
                </div>
              ) : (
                <p className="text-sm text-slate-500">No invoice linked.</p>
              )}
            </div>
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">Lab orders from this visit</p>
              {appointment.labOrders.length === 0 ? (
                <p className="text-sm text-slate-500">No lab tests ordered.</p>
              ) : (
                <ul className="space-y-2">
                  {appointment.labOrders.map((order) => (
                    <li key={order.id} className="rounded-xl border border-slate-200 p-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <Link href={`/lab/${order.id}`} className="inline-flex items-center gap-1.5 font-medium text-brand-700 hover:underline"><FlaskConical className="h-3.5 w-3.5" /> {order.orderNumber}</Link>
                        <Badge tone="slate">{order.status.replace(/_/g, " ").toLowerCase()}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{order.tests.join(", ")}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500">
            <span>Booked {formatDateTime(appointment.createdAt)}</span>
            {appointment.checkedInAt && <span>Checked in {formatDateTime(appointment.checkedInAt)}</span>}
            {appointment.consultationStartedAt && <span>Started {formatDateTime(appointment.consultationStartedAt)}</span>}
            {appointment.completedAt && <span>Completed {formatDateTime(appointment.completedAt)}</span>}
            {appointment.appointmentDate === today && <span className="text-brand-700">Today&apos;s visit</span>}
          </div>
        </div>
      )}
    </Modal>
  );
}
