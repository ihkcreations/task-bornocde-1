"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { CheckCircle2, ClipboardList, FlaskConical, Plus, Search, UserRound, X } from "lucide-react";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  InvoiceStatusBadge,
  LabStatusBadge,
  LoadingBlock,
  Modal,
  PageHeader,
  Spinner,
  StatCard,
  Textarea,
  cn,
} from "@/components/ui";
import { apiFetch, errorMessage, qs } from "@/lib/client";
import { LAB_STATUS_LABELS, type LabOrderStatus } from "@/lib/constants";
import { formatDate, formatDateTime, formatMoney, relativeTime } from "@/lib/format";
import type { LabOrderRow, LabTestItem, PatientDetail, PatientListItem, PatientRef } from "@/lib/types";

const TAB_ORDER: (LabOrderStatus | "ALL" | "ACTIVE")[] = ["ALL", "ACTIVE", "ORDERED", "SAMPLE_COLLECTED", "IN_PROGRESS", "AWAITING_REVIEW", "RELEASED", "CANCELLED"];
const ACTIVE_STATUSES: LabOrderStatus[] = ["ORDERED", "SAMPLE_COLLECTED", "IN_PROGRESS"];

function tabLabel(tab: LabOrderStatus | "ALL" | "ACTIVE"): string {
  if (tab === "ALL") return "All orders";
  if (tab === "ACTIVE") return "In progress";
  return LAB_STATUS_LABELS[tab];
}

export function LabWorklist({ initialStatus, initialQuery, initialNew = false, initialPatientId }: { initialStatus?: string; initialQuery?: string; initialNew?: boolean; initialPatientId?: string }) {
  const user = useSession();
  const router = useRouter();
  const isPathologist = user.role === "PATHOLOGIST";
  const isLabTech = user.role === "LAB_TECHNICIAN";
  const isAdmin = user.role === "ADMIN";
  const canOrder = user.role === "ADMIN" || user.role === "RECEPTIONIST" || user.role === "DOCTOR";

  const defaultTab: LabOrderStatus | "ALL" | "ACTIVE" = isPathologist ? "AWAITING_REVIEW" : isLabTech ? "ACTIVE" : "ALL";
  const initialTab = initialStatus && (TAB_ORDER as string[]).includes(initialStatus) ? (initialStatus as LabOrderStatus | "ALL" | "ACTIVE") : defaultTab;

  const [tab, setTab] = useState<LabOrderStatus | "ALL" | "ACTIVE">(initialTab);
  const [query, setQuery] = useState(initialQuery ?? "");
  const [debounced, setDebounced] = useState(initialQuery ?? "");
  const [orderOpen, setOrderOpen] = useState(initialNew && canOrder);
  const [prefillPatientId, setPrefillPatientId] = useState<string | null>(initialPatientId ?? null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const key = `/api/lab-orders${qs({ q: debounced || undefined, limit: 300 })}`;
  const { data, error, isLoading, mutate } = useSWR<{ items: LabOrderRow[] }>(key, { refreshInterval: 20000 });

  const items = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: items.length, ACTIVE: 0 };
    for (const status of ["ORDERED", "SAMPLE_COLLECTED", "IN_PROGRESS", "AWAITING_REVIEW", "RELEASED", "CANCELLED"] as LabOrderStatus[]) map[status] = 0;
    for (const o of items) {
      map[o.status] += 1;
      if (ACTIVE_STATUSES.includes(o.status)) map.ACTIVE += 1;
    }
    return map;
  }, [items]);

  const visible = useMemo(() => (tab === "ALL" ? items : tab === "ACTIVE" ? items.filter((o) => ACTIVE_STATUSES.includes(o.status)) : items.filter((o) => o.status === tab)), [items, tab]);

  const awaiting = items.filter((o) => o.status === "AWAITING_REVIEW");
  const readyToCollect = items.filter((o) => o.status === "ORDERED" && o.invoice?.status === "PAID");
  const awaitingPayment = items.filter((o) => o.status === "ORDERED" && o.invoice?.status !== "PAID");
  const inProgress = items.filter((o) => o.status === "IN_PROGRESS" || o.status === "SAMPLE_COLLECTED");

  return (
    <div>
      <PageHeader
        title={isPathologist ? "Report verification" : isLabTech ? "Lab worklist" : "Diagnostics"}
        description={
          isPathologist
            ? "Review results submitted by the lab, then verify and release reports to patients — or return them with a reason."
            : isLabTech
              ? "Collect samples once the invoice is paid, process tests and submit results for pathologist verification."
              : "Track every diagnostic order from payment and sample collection through processing to pathologist-released reports."
        }
        actions={
          canOrder ? (
            <Button onClick={() => { setPrefillPatientId(null); setOrderOpen(true); }}>
              <Plus className="h-4 w-4" /> New lab order
            </Button>
          ) : undefined
        }
      />

      {/* Role-relevant summary */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Awaiting pathologist review" value={awaiting.length} hint={awaiting.length > 0 && isPathologist ? "Ready for you to verify" : "Submitted by lab technicians"} icon={ClipboardList} tone="violet" />
        <StatCard label="Ready for sample collection" value={readyToCollect.length} hint="Paid orders waiting at the lab desk" icon={CheckCircle2} tone="green" />
        <StatCard label="Awaiting payment" value={awaitingPayment.length} hint="Collection blocked until the invoice is paid" icon={FlaskConical} tone="amber" />
        <StatCard label="Being processed" value={inProgress.length} hint="Collected or currently running" icon={FlaskConical} tone="sky" />
      </div>

      <Card className="mb-5 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search order number, barcode, report code, patient name, phone or MRN…" className="pl-9" aria-label="Search lab orders" />
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3.5">
          {TAB_ORDER.map((t) => {
            const active = tab === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition", active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}
              >
                {tabLabel(t)}
                <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold", active ? "bg-white/20 text-white" : "bg-white text-slate-500")}>{counts[t] ?? 0}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {error && !data && (
        <Alert tone="red" title="Could not load lab orders">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button></Alert>
      )}

      <Card className="overflow-hidden">
        {isLoading && !data ? (
          <LoadingBlock label="Loading diagnostic orders…" />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={FlaskConical}
            title={tab === "AWAITING_REVIEW" && isPathologist ? "Nothing waiting for verification" : "No lab orders in this view"}
            description={tab === "AWAITING_REVIEW" && isPathologist ? "When a technician submits results, the order appears here for your review." : "Try another tab or clear the search."}
            action={canOrder && items.length === 0 ? <Button onClick={() => setOrderOpen(true)}><Plus className="h-4 w-4" /> New lab order</Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="th">Order</th>
                  <th className="th">Patient</th>
                  <th className="th">Tests</th>
                  {isAdmin && <th className="th">Branch</th>}
                  <th className="th">Referred by</th>
                  <th className="th">Status</th>
                  <th className="th">Invoice</th>
                  <th className="th">Created</th>
                  <th className="th text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((o) => (
                  <tr key={o.id} className="align-top hover:bg-slate-50/60">
                    <td className="td">
                      <Link href={`/lab/${o.id}`} className="font-medium text-brand-700 hover:underline">{o.orderNumber}</Link>
                      {o.sampleBarcode && <p className="text-xs text-slate-500">Sample {o.sampleBarcode}</p>}
                      {o.reportCode && <p className="text-xs text-emerald-700">{o.reportCode}</p>}
                    </td>
                    <td className="td">
                      <p className="font-medium text-slate-900">{o.patient.fullName}</p>
                      <p className="text-xs text-slate-500">{o.patient.mrn} · {o.patient.phone}</p>
                    </td>
                    <td className="td">
                      <p className="max-w-[16rem] text-sm text-slate-700">{o.tests.slice(0, 2).join(", ")}{o.tests.length > 2 ? ` +${o.tests.length - 2} more` : ""}</p>
                      {o.abnormalCount > 0 && o.status === "RELEASED" && <p className="text-xs font-medium text-amber-700">{o.abnormalCount} abnormal result{o.abnormalCount === 1 ? "" : "s"}</p>}
                    </td>
                    {isAdmin && <td className="td text-xs text-slate-600">{o.branch.name.replace("MediFlow ", "")}</td>}
                    <td className="td text-xs text-slate-600">{o.doctorName ? `Dr. ${o.doctorName}` : <span className="text-slate-400">Walk-in / desk</span>}</td>
                    <td className="td">
                      <LabStatusBadge status={o.status} />
                      {o.status === "IN_PROGRESS" && o.rejectionReason && <p className="mt-1 max-w-[12rem] text-xs text-rose-600">Returned: {o.rejectionReason}</p>}
                    </td>
                    <td className="td">
                      {o.invoice ? (
                        <div className="space-y-1">
                          <InvoiceStatusBadge status={o.invoice.status} />
                          {o.invoice.balanceDue > 0 && o.invoice.status !== "CANCELLED" && <p className="text-xs font-medium text-rose-600">{formatMoney(o.invoice.balanceDue)} due</p>}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="td whitespace-nowrap text-xs text-slate-500">
                      <span title={formatDateTime(o.createdAt)}>{relativeTime(o.createdAt)}</span>
                      {o.releasedAt && <p className="text-[11px] text-slate-400">Released {formatDate(o.releasedAt.slice(0, 10))}</p>}
                    </td>
                    <td className="td text-right">
                      <Link href={`/lab/${o.id}`} className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50">
                        {o.status === "AWAITING_REVIEW" && isPathologist ? "Review" : o.status === "RELEASED" ? "View report" : "Open"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            <span>Showing {visible.length} of {items.length} orders</span>
            <span>Updates every 20 seconds</span>
          </div>
        )}
      </Card>

      {orderOpen && canOrder && (
        <NewLabOrderModal
          defaultPatientId={prefillPatientId ?? undefined}
          onClose={() => setOrderOpen(false)}
          onCreated={(orderId, orderNumber, total) => {
            setOrderOpen(false);
            void mutate();
            router.push(`/lab/${orderId}`);
            void orderNumber;
            void total;
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// New lab order modal
// ---------------------------------------------------------------------------
function NewLabOrderModal({ onClose, onCreated, defaultPatientId }: { onClose: () => void; onCreated: (orderId: string, orderNumber: string, total: number) => void; defaultPatientId?: string }) {
  const toast = useToast();
  const { data: testData, error: testsError, isLoading: testsLoading, mutate: retryTests } = useSWR<{ tests: LabTestItem[] }>("/api/lab-tests");
  const tests = useMemo(() => (testData?.tests ?? []).filter((t) => t.isActive), [testData]);

  const [patient, setPatient] = useState<PatientRef | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Prefill from ?patientId= (e.g. opened from a patient's record).
  const { data: prefillData } = useSWR<{ patient: PatientDetail }>(defaultPatientId ? `/api/patients/${defaultPatientId}` : null);
  useEffect(() => {
    if (prefillData?.patient) {
      const p = prefillData.patient;
      setPatient({ id: p.id, mrn: p.mrn, fullName: p.fullName, phone: p.phone });
    }
  }, [prefillData]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const searchKey = !patient && debounced.length >= 2 ? `/api/patients${qs({ q: debounced, limit: 6 })}` : null;
  const { data: searchData, isLoading: searching } = useSWR<{ items: PatientListItem[] }>(searchKey);

  const grouped = useMemo(() => {
    const map = new Map<string, LabTestItem[]>();
    for (const t of tests) {
      const list = map.get(t.category) ?? [];
      list.push(t);
      map.set(t.category, list);
    }
    return [...map.entries()];
  }, [tests]);

  const selectedTests = tests.filter((t) => selected.has(t.id));
  const total = selectedTests.reduce((sum, t) => sum + t.price, 0);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!patient) {
      setError("Select the patient this order is for.");
      return;
    }
    if (selected.size === 0) {
      setError("Select at least one test.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<{ order: { id: string; orderNumber: string; invoice: { total: number } | null } }>("/api/lab-orders", {
        method: "POST",
        body: { patientId: patient.id, labTestIds: [...selected], notes: notes.trim() || undefined },
      });
      toast.success(`Lab order ${result.order.orderNumber} created · ${formatMoney(result.order.invoice?.total ?? total)} invoice generated.`);
      onCreated(result.order.id, result.order.orderNumber, total);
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
      title="New lab order"
      description="Creates the diagnostic order and its invoice together. Collection is blocked until the invoice is paid."
      size="xl"
      footer={
        <>
          <div className="mr-auto hidden text-sm text-slate-600 sm:block">
            {selectedTests.length} test{selectedTests.length === 1 ? "" : "s"} selected · <span className="font-semibold text-slate-900">{formatMoney(total)}</span>
          </div>
          <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" form="new-lab-order-form" loading={submitting} disabled={!patient || selected.size === 0 || tests.length === 0}>Create order &amp; invoice</Button>
        </>
      }
    >
      <form id="new-lab-order-form" onSubmit={submit} className="space-y-5" noValidate>
        {error && <Alert tone="red" title="Could not create the lab order">{error}</Alert>}

        {patient ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-brand-700 ring-1 ring-brand-200"><UserRound className="h-4 w-4" /></span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">{patient.fullName}</p>
                <p className="text-xs text-slate-500">{patient.mrn} · {patient.phone}</p>
              </div>
            </div>
            {!defaultPatientId && (
              <button type="button" onClick={() => setPatient(null)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white hover:text-slate-900">
                <X className="h-3.5 w-3.5" /> Change
              </button>
            )}
          </div>
        ) : (
          <Field label="Patient" required hint="Search by name, phone or MRN.">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. Rahim, 01711000001 or PT-000001" className="pl-9" autoComplete="off" autoFocus />
              {searching && <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" />}
            </div>
            {debounced.length >= 2 && (
              <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                {searchData?.items?.length ? (
                  <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto">
                    {searchData.items.map((p) => (
                      <li key={p.id}>
                        <button type="button" onClick={() => { setPatient({ id: p.id, mrn: p.mrn, fullName: p.fullName, phone: p.phone }); setQuery(""); }} className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-slate-50">
                          <span className="min-w-0"><span className="block truncate font-medium text-slate-900">{p.fullName}</span><span className="block text-xs text-slate-500">{p.mrn} · {p.phone} · {p.age} yrs</span></span>
                          <span className="shrink-0 text-xs font-medium text-brand-700">Select</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-3.5 py-3 text-sm text-slate-500">{searching ? "Searching…" : "No patient found. Register the patient first."}</p>
                )}
              </div>
            )}
          </Field>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="label !mb-0">Tests <span className="text-rose-500">*</span></p>
            {selected.size > 0 && (
              <button type="button" onClick={() => setSelected(new Set())} className="text-xs font-medium text-slate-500 hover:text-slate-800">Clear selection</button>
            )}
          </div>
          {testsLoading && !testData ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 py-8 text-sm text-slate-500"><Spinner /> Loading test catalogue…</div>
          ) : testsError ? (
            <Alert tone="red">Could not load the test catalogue. <button type="button" className="font-semibold underline" onClick={() => void retryTests()}>Try again</button></Alert>
          ) : (
            <div className="grid max-h-80 gap-4 overflow-y-auto rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
              {grouped.map(([category, list]) => (
                <div key={category}>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{category}</p>
                  <ul className="space-y-1">
                    {list.map((t) => {
                      const checked = selected.has(t.id);
                      return (
                        <li key={t.id}>
                          <label className={cn("flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm transition", checked ? "border-brand-300 bg-brand-50/60" : "border-transparent hover:bg-slate-50")}>
                            <input type="checkbox" checked={checked} onChange={() => toggle(t.id)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium leading-snug text-slate-800">{t.name}</span>
                              <span className="block text-xs text-slate-500">{t.sampleType} · {t.turnaroundHours}h turnaround</span>
                            </span>
                            <span className="shrink-0 text-sm font-medium text-slate-700">{formatMoney(t.price)}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        <Field label="Clinical notes for the lab (optional)" htmlFor="lab-order-notes">
          <Textarea id="lab-order-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Fasting sample; repeat test after 3 months" />
        </Field>

        {selectedTests.length > 0 && (
          <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm">
            <div className="flex items-center justify-between"><span className="text-slate-600">Selected tests</span><span className="font-semibold text-slate-900">{formatMoney(total)}</span></div>
            <p className="mt-1 text-xs text-slate-500">{selectedTests.map((t) => t.name).join(", ")}</p>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><Badge tone="amber">Payment gate</Badge> The lab cannot collect the sample until this invoice is paid in full.</p>
          </div>
        )}
      </form>
    </Modal>
  );
}
