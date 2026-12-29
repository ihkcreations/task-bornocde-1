"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { ChevronLeft, ChevronRight, Search, UserPlus, Users } from "lucide-react";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, LoadingBlock, Modal, PageHeader, Select, Textarea, cn } from "@/components/ui";
import { ApiError, apiFetch, errorMessage, qs } from "@/lib/client";
import { BLOOD_GROUPS, GENDERS, GENDER_LABELS, type Gender } from "@/lib/constants";
import type { BranchItem, PatientListItem } from "@/lib/types";

interface PatientsResponse {
  items: PatientListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const EMPTY_FORM = {
  fullName: "",
  phone: "",
  email: "",
  gender: "MALE" as Gender,
  dateOfBirth: "",
  bloodGroup: "",
  address: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  allergies: "",
  branchId: "",
};

export function PatientsList({ initialNew = false }: { initialNew?: boolean }) {
  const user = useSession();
  const router = useRouter();
  const toast = useToast();
  const canRegister = user.role === "ADMIN" || user.role === "RECEPTIONIST";
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [registerOpen, setRegisterOpen] = useState(initialNew && canRegister);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const key = `/api/patients${qs({ q: debounced || undefined, page, limit: 12 })}`;
  const { data, error, isLoading, mutate } = useSWR<PatientsResponse>(key);

  return (
    <div>
      <PageHeader
        title="Patients"
        description="One shared medical record across every branch — search by name, phone or MRN. Registering an existing phone number is blocked to prevent duplicates."
        actions={
          canRegister ? (
            <Button onClick={() => setRegisterOpen(true)}>
              <UserPlus className="h-4 w-4" /> Register patient
            </Button>
          ) : undefined
        }
      />

      <Card className="mb-5 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by patient name, mobile number or MRN…" className="pl-9" aria-label="Search patients" autoFocus />
        </div>
      </Card>

      {error && !data && (
        <Alert tone="red" title="Could not load patients">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button></Alert>
      )}

      <Card className="overflow-hidden">
        {isLoading && !data ? (
          <LoadingBlock label="Searching patients…" />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={Users}
            title={debounced ? `No patients match “${debounced}”` : "No patients yet"}
            description={debounced ? "Check the spelling, try a phone number, or register a new patient." : "Register the first patient to get started."}
            action={canRegister && !debounced ? <Button onClick={() => setRegisterOpen(true)}><UserPlus className="h-4 w-4" /> Register patient</Button> : undefined}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="th">Patient</th>
                    <th className="th">Phone</th>
                    <th className="th">Age / Gender</th>
                    <th className="th">Registered at</th>
                    <th className="th">Portal</th>
                    <th className="th">Visits</th>
                    <th className="th">Lab orders</th>
                    <th className="th text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="td">
                        <Link href={`/patients/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{p.fullName}</Link>
                        <p className="text-xs text-slate-500">{p.mrn}{p.bloodGroup ? ` · ${p.bloodGroup}` : ""}</p>
                      </td>
                      <td className="td whitespace-nowrap">{p.phone}</td>
                      <td className="td whitespace-nowrap">{p.age} yrs · {GENDER_LABELS[p.gender]}</td>
                      <td className="td text-xs text-slate-600">{p.branchName.replace("MediFlow ", "")}</td>
                      <td className="td">{p.hasPortalAccount ? <Badge tone="green">Linked</Badge> : <span className="text-xs text-slate-400">No account</span>}</td>
                      <td className="td">{p.appointmentsCount}</td>
                      <td className="td">{p.labOrdersCount}</td>
                      <td className="td text-right">
                        <Link href={`/patients/${p.id}`} className="text-sm font-medium text-brand-700 hover:underline">Open record</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              <span>{data.total} patient{data.total === 1 ? "" : "s"} · page {data.page} of {data.totalPages}</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft className="h-3.5 w-3.5" /> Previous</Button>
                <Button variant="outline" size="sm" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight className="h-3.5 w-3.5" /></Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {registerOpen && (
        <RegisterPatientModal
          onClose={() => setRegisterOpen(false)}
          onRegistered={(patientId, name, mrn) => {
            toast.success(`Registered ${name} (${mrn}).`);
            setRegisterOpen(false);
            router.push(`/patients/${patientId}`);
          }}
        />
      )}
    </div>
  );
}

export function RegisterPatientModal({ onClose, onRegistered }: { onClose: () => void; onRegistered: (patientId: string, name: string, mrn: string) => void }) {
  const user = useSession();
  const isAdmin = user.role === "ADMIN";
  const { data: branchData } = useSWR<{ branches: BranchItem[] }>(isAdmin ? "/api/branches" : null);
  const branches = useMemo(() => (branchData?.branches ?? []).filter((b) => b.isActive), [branchData]);

  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setExistingId(null);
    setSubmitting(true);
    try {
      const result = await apiFetch<{ patient: { id: string; fullName: string; mrn: string } }>("/api/patients", {
        method: "POST",
        body: {
          fullName: form.fullName,
          phone: form.phone,
          email: form.email || undefined,
          gender: form.gender,
          dateOfBirth: form.dateOfBirth,
          bloodGroup: form.bloodGroup || undefined,
          address: form.address || undefined,
          emergencyContactName: form.emergencyContactName || undefined,
          emergencyContactPhone: form.emergencyContactPhone || undefined,
          allergies: form.allergies || undefined,
          branchId: isAdmin ? form.branchId || undefined : undefined,
        },
      });
      onRegistered(result.patient.id, result.patient.fullName, result.patient.mrn);
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && err.code === "PHONE_TAKEN") {
        const details = err.details as { patientId?: string } | undefined;
        setExistingId(details?.patientId ?? null);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Register a new patient"
      description="Patient records are shared across all branches. Phone numbers are unique across the organisation."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" form="register-patient-form" loading={submitting}>Register patient</Button>
        </>
      }
    >
      <form id="register-patient-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <Alert tone="red" title="Could not register patient">
            {error}
            {existingId && (
              <div className="mt-2">
                <Link href={`/patients/${existingId}`} className="inline-flex items-center rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50">
                  Open the existing patient record instead →
                </Link>
              </div>
            )}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="reg-name" required className="sm:col-span-2">
            <Input id="reg-name" value={form.fullName} onChange={(e) => set("fullName", e.target.value)} required placeholder="Patient's full name" />
          </Field>
          <Field label="Mobile number" htmlFor="reg-phone" required>
            <Input id="reg-phone" value={form.phone} onChange={(e) => set("phone", e.target.value)} required placeholder="01712345678" inputMode="tel" />
          </Field>
          <Field label="Email (optional)" htmlFor="reg-email">
            <Input id="reg-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="For receipts & portal linking" />
          </Field>
          <Field label="Gender" htmlFor="reg-gender" required>
            <Select id="reg-gender" value={form.gender} onChange={(e) => set("gender", e.target.value as Gender)}>
              {GENDERS.map((g) => <option key={g} value={g}>{GENDER_LABELS[g]}</option>)}
            </Select>
          </Field>
          <Field label="Date of birth" htmlFor="reg-dob" required>
            <Input id="reg-dob" type="date" value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} max={new Date().toISOString().slice(0, 10)} required />
          </Field>
          <Field label="Blood group" htmlFor="reg-blood">
            <Select id="reg-blood" value={form.bloodGroup} onChange={(e) => set("bloodGroup", e.target.value)}>
              <option value="">Unknown</option>
              {BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}
            </Select>
          </Field>
          {isAdmin ? (
            <Field label="Registration branch" htmlFor="reg-branch" hint="Defaults to your branch; admins can pick any active branch.">
              <Select id="reg-branch" value={form.branchId} onChange={(e) => set("branchId", e.target.value)}>
                <option value="">Default (head office / first branch)</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
          ) : (
            <Field label="Registration branch">
              <Input value={user.branchName ?? "—"} disabled />
            </Field>
          )}
          <Field label="Address" htmlFor="reg-address" className="sm:col-span-2">
            <Textarea id="reg-address" value={form.address} onChange={(e) => set("address", e.target.value)} rows={2} placeholder="House, road, area, city" />
          </Field>
          <Field label="Emergency contact name" htmlFor="reg-emg-name">
            <Input id="reg-emg-name" value={form.emergencyContactName} onChange={(e) => set("emergencyContactName", e.target.value)} placeholder="e.g. Spouse / parent" />
          </Field>
          <Field label="Emergency contact phone" htmlFor="reg-emg-phone">
            <Input id="reg-emg-phone" value={form.emergencyContactPhone} onChange={(e) => set("emergencyContactPhone", e.target.value)} placeholder="01712345678" inputMode="tel" />
          </Field>
          <Field label="Known allergies" htmlFor="reg-allergies" className="sm:col-span-2" hint="Shown prominently to doctors and reception.">
            <Input id="reg-allergies" value={form.allergies} onChange={(e) => set("allergies", e.target.value)} placeholder="e.g. Penicillin, sulfa drugs" maxLength={500} />
          </Field>
        </div>
        <p className={cn("text-xs text-slate-500")}>
          The patient receives a permanent MRN (e.g. PT-000013) that works at every branch. They can later self-register for the portal using the same full name and phone number.
        </p>
      </form>
    </Modal>
  );
}

// Suppress unused import warning if Badge usage changes in future refactors
void Badge;
