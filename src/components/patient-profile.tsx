"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  FlaskConical,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldAlert,
  UserRound,
  Wallet,
} from "lucide-react";
import { useSession } from "@/components/session-context";
import { AppointmentBookingForm } from "@/components/appointments";
import { useToast } from "@/components/toast";
import {
  Alert,
  AppointmentStatusBadge,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  InvoiceStatusBadge,
  LabStatusBadge,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Textarea,
  buttonStyles,
  cn,
} from "@/components/ui";
import { ApiError, apiFetch, errorMessage, qs } from "@/lib/client";
import { BLOOD_GROUPS, GENDERS, GENDER_LABELS, type Gender } from "@/lib/constants";
import { ageFromDob, formatDate, formatDateTime, formatMoney, formatSlotRange, todayDhaka } from "@/lib/format";
import type { DoctorItem, PatientDetail } from "@/lib/types";

export function PatientProfile({ id }: { id: string }) {
  const user = useSession();
  const toast = useToast();
  const canEdit = user.role === "ADMIN" || user.role === "RECEPTIONIST";
  const canLinkInvoices = user.role === "ADMIN" || user.role === "RECEPTIONIST";
  const [editOpen, setEditOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);

  const { data, error, isLoading, mutate } = useSWR<{ patient: PatientDetail }>(`/api/patients/${id}`);
  const { data: doctorData } = useSWR<{ doctors: DoctorItem[] }>(bookOpen ? "/api/doctors" : null);
  const patient = data?.patient;

  const doctors = useMemo(() => {
    const all = (doctorData?.doctors ?? []).filter((d) => d.isActive);
    if (user.role === "ADMIN") return all;
    return all.filter((d) => d.branchId === user.branchId);
  }, [doctorData, user.role, user.branchId]);

  if (isLoading && !patient) {
    return (
      <div>
        <PageHeader title="Patient record" />
        <LoadingBlock label="Loading patient record…" />
      </div>
    );
  }
  if (error || !patient) {
    return (
      <div>
        <PageHeader title="Patient record" />
        <Alert tone="red" title="Could not open this patient record">
          {errorMessage(error)}{" "}
          <Link href="/patients" className="font-semibold underline">Back to patients</Link>
        </Alert>
      </div>
    );
  }

  const today = todayDhaka();
  const upcoming = patient.appointments.filter((a) => a.appointmentDate >= today && ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION"].includes(a.status));

  return (
    <div>
      <Link href="/patients" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> All patients
      </Link>

      {/* Header card */}
      <Card className="mb-6 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-600/10 text-lg font-semibold text-brand-800">
              {patient.fullName.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{patient.fullName}</h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <Badge tone="brand">{patient.mrn}</Badge>
                <Badge tone="slate">{GENDER_LABELS[patient.gender]}</Badge>
                <Badge tone="slate">{patient.age} yrs · DOB {formatDate(patient.dateOfBirth)}</Badge>
                {patient.bloodGroup && <Badge tone="red">{patient.bloodGroup}</Badge>}
                {patient.hasPortalAccount ? <Badge tone="green">Portal linked</Badge> : <Badge tone="slate">No portal account</Badge>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <Button onClick={() => setBookOpen(true)}>
                <CalendarPlus className="h-4 w-4" /> Book appointment
              </Button>
            )}
            <Link href={`/lab${qs({ new: 1, patientId: patient.id })}`} className={buttonStyles("outline", "md")}>
              <FlaskConical className="h-4 w-4" /> Order lab tests
            </Link>
            {canEdit && (
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" /> Edit details
              </Button>
            )}
          </div>
        </div>

        {patient.allergies && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <p><span className="font-semibold">Allergies:</span> {patient.allergies}</p>
          </div>
        )}
      </Card>

      {/* Info grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Contact</p>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            <li className="flex items-start gap-2"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> {patient.phone}</li>
            <li className="flex items-start gap-2"><Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> {patient.email ?? <span className="text-slate-400">No email</span>}</li>
            <li className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> {patient.address ?? <span className="text-slate-400">No address</span>}</li>
          </ul>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Emergency contact</p>
          {patient.emergencyContactName || patient.emergencyContactPhone ? (
            <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
              <li className="font-medium">{patient.emergencyContactName ?? "—"}</li>
              <li className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-slate-400" /> {patient.emergencyContactPhone ?? "—"}</li>
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-400">Not provided</p>
          )}
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Registration</p>
          <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
            <li>{patient.registrationBranch.name}</li>
            <li className="text-xs text-slate-500">Registered {formatDate(patient.createdAt.slice(0, 10))}</li>
            <li className="text-xs text-slate-500">{patient.hasPortalAccount ? `Portal: ${patient.portalEmail}` : "Patient can self-register online with this name & phone"}</li>
          </ul>
        </Card>
        <Card className={cn("p-4", patient.outstandingBalance > 0 && "border-rose-200 bg-rose-50/40")}>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Outstanding balance</p>
          <p className={cn("mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight", patient.outstandingBalance > 0 ? "text-rose-700" : "text-slate-900")}>
            <Wallet className="h-5 w-5 text-slate-400" /> {formatMoney(patient.outstandingBalance)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Across {patient.invoices.filter((i) => i.balanceDue > 0).length} open invoice(s)</p>
        </Card>
      </div>

      {upcoming.length > 0 && (
        <Card className="mt-6 border-brand-200 bg-brand-50/40">
          <CardHeader title="Upcoming visits" subtitle="Next booked appointments across all branches" />
          <ul className="divide-y divide-brand-100">
            {upcoming.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Dr. {a.doctorName} · {a.branchName}</p>
                  <p className="text-xs text-slate-500">{formatDate(a.appointmentDate, "weekday")} · {formatSlotRange(a.slotStart, a.slotEnd)} · token #{a.tokenNumber}</p>
                </div>
                <div className="flex items-center gap-2">
                  <AppointmentStatusBadge status={a.status} />
                  <Link href={`/appointments?date=${a.appointmentDate}`} className="text-xs font-medium text-brand-700 hover:underline">Open day →</Link>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Appointment history */}
      <Card className="mt-6 overflow-hidden">
        <CardHeader title="Appointment history" subtitle="Most recent 10 visits" />
        {patient.appointments.length === 0 ? (
          <EmptyState icon={UserRound} title="No visits yet" description="Book the patient's first appointment to see it here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="th">Date & time</th>
                  <th className="th">Doctor</th>
                  <th className="th">Branch</th>
                  <th className="th">Status</th>
                  <th className="th">Invoice</th>
                  <th className="th text-right">Day view</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patient.appointments.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/60">
                    <td className="td whitespace-nowrap"><p className="font-medium text-slate-800">{formatDate(a.appointmentDate, "weekday")}</p><p className="text-xs text-slate-500">{formatSlotRange(a.slotStart, a.slotEnd)} · token #{a.tokenNumber}</p></td>
                    <td className="td">Dr. {a.doctorName}</td>
                    <td className="td text-xs text-slate-600">{a.branchName.replace("MediFlow ", "")}</td>
                    <td className="td"><AppointmentStatusBadge status={a.status} /></td>
                    <td className="td">{a.invoice ? <div className="space-y-1"><InvoiceStatusBadge status={a.invoice.status} />{a.invoice.balanceDue > 0 && a.invoice.status !== "CANCELLED" && <p className="text-xs font-medium text-rose-600">{formatMoney(a.invoice.balanceDue)} due</p>}</div> : <span className="text-slate-400">—</span>}</td>
                    <td className="td text-right"><Link href={`/appointments?date=${a.appointmentDate}`} className="text-xs font-medium text-brand-700 hover:underline">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Lab orders */}
        <Card className="overflow-hidden">
          <CardHeader title="Lab orders" subtitle="Recent diagnostic orders" action={<Link href={`/lab${qs({ q: patient.mrn })}`} className="text-xs font-medium text-brand-700 hover:underline">All orders →</Link>} />
          {patient.labOrders.length === 0 ? (
            <EmptyState icon={FlaskConical} title="No lab orders" description="Orders placed for this patient will show up here." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {patient.labOrders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <Link href={`/lab/${o.id}`} className="text-sm font-medium text-brand-700 hover:underline">{o.orderNumber}</Link>
                    <p className="truncate text-xs text-slate-500">{o.tests.join(", ")}</p>
                    <p className="text-[11px] text-slate-400">{formatDate(o.createdAt.slice(0, 10))} · {o.branchName.replace("MediFlow ", "")}{o.doctorName ? ` · Dr. ${o.doctorName}` : ""}</p>
                  </div>
                  <LabStatusBadge status={o.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Invoices */}
        <Card className="overflow-hidden">
          <CardHeader title="Invoices" subtitle="Recent billing records" />
          {patient.invoices.length === 0 ? (
            <EmptyState icon={Wallet} title="No invoices" description="Invoices are created automatically for appointments and lab orders." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="th">Invoice</th>
                    <th className="th">Total</th>
                    <th className="th">Balance</th>
                    <th className="th">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {patient.invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/60">
                      <td className="td">
                        {canLinkInvoices ? (
                          <Link href={`/invoices/${inv.id}`} className="font-medium text-brand-700 hover:underline">{inv.invoiceNumber}</Link>
                        ) : (
                          <span className="font-medium text-slate-800">{inv.invoiceNumber}</span>
                        )}
                        <p className="text-[11px] text-slate-400">{formatDate(inv.createdAt.slice(0, 10))}</p>
                      </td>
                      <td className="td">{formatMoney(inv.total)}</td>
                      <td className={cn("td", inv.balanceDue > 0 && inv.status !== "CANCELLED" && "font-medium text-rose-600")}>{formatMoney(inv.balanceDue)}</td>
                      <td className="td"><InvoiceStatusBadge status={inv.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
        <span className="inline-flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" /> Record version v{patient.version}</span>
        <span>Last updated {formatDateTime(patient.updatedAt)}</span>
        <span>Every change is recorded in the audit trail with who changed what.</span>
      </p>

      {editOpen && (
        <EditPatientModal
          patient={patient}
          onClose={() => setEditOpen(false)}
          onReload={() => void mutate()}
          onUpdated={(updated) => {
            void mutate({ patient: updated }, { revalidate: false });
            setEditOpen(false);
            toast.success("Patient details updated.");
          }}
        />
      )}

      {bookOpen && (
        <Modal open onClose={() => setBookOpen(false)} title={`Book appointment for ${patient.fullName}`} description={`${patient.mrn} · ${patient.phone}`} size="lg">
          <AppointmentBookingForm
            doctors={doctors}
            fixedPatient={{ id: patient.id, mrn: patient.mrn, fullName: patient.fullName, phone: patient.phone }}
            onCancel={() => setBookOpen(false)}
            onBooked={(appointment) => {
              toast.success(`Booked with Dr. ${appointment.doctor.fullName} on ${formatDate(appointment.appointmentDate, "weekday")} at ${formatSlotRange(appointment.slotStart, appointment.slotEnd)} · token #${appointment.tokenNumber}`);
              setBookOpen(false);
              void mutate();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Edit modal with optimistic-lock conflict handling
// ---------------------------------------------------------------------------
type EditableForm = {
  fullName: string;
  phone: string;
  email: string;
  gender: Gender;
  dateOfBirth: string;
  bloodGroup: string;
  address: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  allergies: string;
};

function formFromPatient(p: Pick<PatientDetail, keyof EditableForm>): EditableForm {
  return {
    fullName: p.fullName,
    phone: p.phone,
    email: p.email ?? "",
    gender: p.gender,
    dateOfBirth: p.dateOfBirth,
    bloodGroup: p.bloodGroup ?? "",
    address: p.address ?? "",
    emergencyContactName: p.emergencyContactName ?? "",
    emergencyContactPhone: p.emergencyContactPhone ?? "",
    allergies: p.allergies ?? "",
  };
}

interface ConflictState {
  message: string;
  currentVersion: number;
  lastEditedBy: string | null;
  lastEditedAt: string | null;
  latest: EditableForm & { version?: number };
}

const FIELD_LABELS: Record<keyof EditableForm, string> = {
  fullName: "Full name",
  phone: "Mobile number",
  email: "Email",
  gender: "Gender",
  dateOfBirth: "Date of birth",
  bloodGroup: "Blood group",
  address: "Address",
  emergencyContactName: "Emergency contact name",
  emergencyContactPhone: "Emergency contact phone",
  allergies: "Known allergies",
};

const COMPARE_FIELDS: (keyof EditableForm)[] = ["fullName", "phone", "email", "gender", "dateOfBirth", "bloodGroup", "address", "emergencyContactName", "emergencyContactPhone", "allergies"];

function EditPatientModal({
  patient,
  onClose,
  onReload,
  onUpdated,
}: {
  patient: PatientDetail;
  onClose: () => void;
  onReload: () => void;
  onUpdated: (patient: PatientDetail) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState<EditableForm>(() => formFromPatient(patient));
  const [expectedVersion, setExpectedVersion] = useState(patient.version);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof EditableForm>(key: K, value: EditableForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const result = await apiFetch<{ patient: PatientDetail }>(`/api/patients/${patient.id}`, {
        method: "PATCH",
        body: {
          fullName: form.fullName,
          phone: form.phone,
          email: form.email,
          gender: form.gender,
          dateOfBirth: form.dateOfBirth,
          bloodGroup: form.bloodGroup,
          address: form.address,
          emergencyContactName: form.emergencyContactName,
          emergencyContactPhone: form.emergencyContactPhone,
          allergies: form.allergies,
          expectedVersion,
        },
      });
      onUpdated(result.patient);
    } catch (err) {
      if (err instanceof ApiError && err.code === "VERSION_CONFLICT") {
        const details = err.details as { currentVersion?: number; lastEditedBy?: string | null; lastEditedAt?: string | null; latest?: EditableForm & { version?: number } } | undefined;
        setConflict({
          message: err.message,
          currentVersion: details?.currentVersion ?? expectedVersion + 1,
          lastEditedBy: details?.lastEditedBy ?? null,
          lastEditedAt: details?.lastEditedAt ?? null,
          latest: details?.latest ?? form,
        });
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  }

  function reloadLatest() {
    if (!conflict) return;
    const latest = conflict.latest;
    const nextForm: EditableForm = {
      fullName: latest.fullName,
      phone: latest.phone,
      email: latest.email ?? "",
      gender: latest.gender,
      dateOfBirth: latest.dateOfBirth,
      bloodGroup: latest.bloodGroup ?? "",
      address: latest.address ?? "",
      emergencyContactName: latest.emergencyContactName ?? "",
      emergencyContactPhone: latest.emergencyContactPhone ?? "",
      allergies: latest.allergies ?? "",
    };
    setForm(nextForm);
    setExpectedVersion(conflict.currentVersion);
    setConflict(null);
    onReload();
    toast.info(`Loaded the latest version (v${conflict.currentVersion}). Re-apply your intended changes.`);
  }

  const differences = conflict
    ? COMPARE_FIELDS.filter((field) => (form[field] ?? "") !== ((conflict.latest[field] as string | null) ?? ""))
    : [];

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${patient.fullName}`}
      description={`${patient.mrn} · editing version v${expectedVersion}`}
      size="lg"
      footer={
        conflict ? (
          <>
            <Button variant="outline" onClick={onClose}>Close</Button>
            <Button onClick={reloadLatest}>Reload latest &amp; discard my changes</Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" form="edit-patient-form" loading={saving}>Save changes</Button>
          </>
        )
      }
    >
      {conflict ? (
        <div className="space-y-4">
          <Alert tone="amber" title="Someone else changed this record while you were editing">
            {conflict.message}
            {conflict.lastEditedBy && (
              <p className="mt-1 text-xs">Last edited by <span className="font-semibold">{conflict.lastEditedBy}</span>{conflict.lastEditedAt ? ` at ${formatDateTime(conflict.lastEditedAt)}` : ""}.</p>
            )}
          </Alert>
          <p className="text-sm text-slate-600">Your changes were <span className="font-semibold">not saved</span>, so nothing was overwritten. These fields differ between your form and the latest saved record:</p>
          {differences.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">The fields you edited match the latest version — only other fields changed. Reload the latest data and save again if you still need changes.</p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50">
                  <tr><th className="th">Field</th><th className="th">Your entry</th><th className="th">Latest saved value</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {differences.map((field) => (
                    <tr key={field}>
                      <td className="td font-medium text-slate-700">{FIELD_LABELS[field]}</td>
                      <td className="td whitespace-pre-wrap text-slate-500 line-through decoration-rose-300">{form[field] || <span className="italic">empty</span>}</td>
                      <td className="td whitespace-pre-wrap bg-emerald-50/50 font-medium text-emerald-900">{((conflict.latest[field] as string | null) ?? "") || <span className="italic font-normal">empty</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-slate-500">Reloading replaces the form with the latest saved values and updates the version so you can safely re-apply your edits.</p>
        </div>
      ) : (
        <form id="edit-patient-form" onSubmit={submit} className="space-y-4" noValidate>
          {error && <Alert tone="red" title="Could not save changes">{error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="edit-name" required className="sm:col-span-2">
              <Input id="edit-name" value={form.fullName} onChange={(e) => set("fullName", e.target.value)} required />
            </Field>
            <Field label="Mobile number" htmlFor="edit-phone" required hint="Unique across the organisation.">
              <Input id="edit-phone" value={form.phone} onChange={(e) => set("phone", e.target.value)} required inputMode="tel" />
            </Field>
            <Field label="Email" htmlFor="edit-email">
              <Input id="edit-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />
            </Field>
            <Field label="Gender" htmlFor="edit-gender" required>
              <Select id="edit-gender" value={form.gender} onChange={(e) => set("gender", e.target.value as Gender)}>
                {GENDERS.map((g) => <option key={g} value={g}>{GENDER_LABELS[g]}</option>)}
              </Select>
            </Field>
            <Field label="Date of birth" htmlFor="edit-dob" required hint={`${ageFromDob(form.dateOfBirth || patient.dateOfBirth)} years old`}>
              <Input id="edit-dob" type="date" value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} max={todayDhaka()} required />
            </Field>
            <Field label="Blood group" htmlFor="edit-blood">
              <Select id="edit-blood" value={form.bloodGroup} onChange={(e) => set("bloodGroup", e.target.value)}>
                <option value="">Unknown</option>
                {BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}
              </Select>
            </Field>
            <Field label="Address" htmlFor="edit-address" className="sm:col-span-2">
              <Textarea id="edit-address" value={form.address} onChange={(e) => set("address", e.target.value)} rows={2} />
            </Field>
            <Field label="Emergency contact name" htmlFor="edit-emg-name">
              <Input id="edit-emg-name" value={form.emergencyContactName} onChange={(e) => set("emergencyContactName", e.target.value)} />
            </Field>
            <Field label="Emergency contact phone" htmlFor="edit-emg-phone">
              <Input id="edit-emg-phone" value={form.emergencyContactPhone} onChange={(e) => set("emergencyContactPhone", e.target.value)} inputMode="tel" />
            </Field>
            <Field label="Known allergies" htmlFor="edit-allergies" className="sm:col-span-2">
              <Input id="edit-allergies" value={form.allergies} onChange={(e) => set("allergies", e.target.value)} maxLength={500} placeholder="Leave empty if none known" />
            </Field>
          </div>
          <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500">
            <span className="font-semibold text-slate-700">Optimistic locking is on:</span> this form carries version v{expectedVersion}. If another staff member saves the record first, your save is rejected with the latest values instead of silently overwriting their work.
          </p>
        </form>
      )}
    </Modal>
  );
}
