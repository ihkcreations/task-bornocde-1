"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FlaskConical,
  Lock,
  Printer,
  RefreshCw,
  Send,
  ShieldAlert,
  Undo2,
} from "lucide-react";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast";
import { ReportDocument } from "@/components/report-document";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  FlagBadge,
  InvoiceStatusBadge,
  LabStatusBadge,
  LoadingBlock,
  Modal,
  Select,
  Textarea,
  cn,
} from "@/components/ui";
import { ApiError, apiFetch, errorMessage } from "@/lib/client";
import { RESULT_FLAGS, RESULT_FLAG_LABELS, GENDER_LABELS, type ResultFlag } from "@/lib/constants";
import { ageFromDob, formatDate, formatDateTime, formatMoney, formatTime } from "@/lib/format";
import type { LabOrderDetail } from "@/lib/types";

type ResultDraft = { value: string; flag: string; range: string };

export function LabOrderDetailView({ id }: { id: string }) {
  const user = useSession();
  const toast = useToast();
  const { data, error, isLoading, isValidating, mutate } = useSWR<{ order: LabOrderDetail }>(`/api/lab-orders/${id}`, { refreshInterval: 15000 });
  const order = data?.order;

  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ResultDraft>>({});
  const [reviewNote, setReviewNote] = useState("");
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);

  const isLabTech = user.role === "LAB_TECHNICIAN";
  const isPathologist = user.role === "PATHOLOGIST";
  const canSeeInvoiceLink = user.role === "ADMIN" || user.role === "RECEPTIONIST";

  // Initialise editable result drafts whenever the order enters/updates in IN_PROGRESS.
  useEffect(() => {
    if (!order || order.status !== "IN_PROGRESS") return;
    const next: Record<string, ResultDraft> = {};
    for (const item of order.items) {
      next[item.id] = {
        value: item.resultValue ?? "",
        flag: item.flag ?? "",
        range: item.referenceRange ?? "",
      };
    }
    setDrafts(next);
    setActionError(null);
  }, [order?.id, order?.version, order?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const invoicePaid = Boolean(order?.invoice && order.invoice.status === "PAID" && order.invoice.balanceDue <= 0);

  const stages = useMemo(() => {
    if (!order) return [];
    return [
      { label: "Order placed", at: order.createdAt, by: order.people.createdBy, extra: null as string | null },
      { label: "Sample collected", at: order.collectedAt, by: order.people.collectedBy, extra: order.sampleBarcode },
      { label: "Processing & results", at: order.processingStartedAt, by: order.people.collectedBy, extra: order.status === "IN_PROGRESS" && order.rejectionReason ? "Returned for correction" : null },
      { label: "Pathologist review", at: order.submittedAt, by: order.people.submittedBy, extra: null },
      { label: "Report released", at: order.releasedAt, by: order.people.reviewedBy, extra: order.reportCode },
    ];
  }, [order]);

  async function transition(action: string, payload: Record<string, unknown>, successMessage: (updated: LabOrderDetail) => string) {
    if (!order) return;
    setActionError(null);
    setBusy(action);
    try {
      const result = await apiFetch<{ order: LabOrderDetail }>(`/api/lab-orders/${order.id}/transition`, {
        method: "POST",
        body: { action, version: order.version, ...payload },
      });
      toast.success(successMessage(result.order));
      setRejectMode(false);
      setRejectReason("");
      setReviewNote("");
      setCancelOpen(false);
      setCancelReason("");
      void mutate({ order: result.order }, { revalidate: false });
    } catch (err) {
      const message = errorMessage(err);
      setActionError(message);
      toast.error(message);
      if (err instanceof ApiError && ["VERSION_CONFLICT", "INVALID_TRANSITION", "INVALID_STATUS"].includes(err.code)) {
        void mutate();
      }
      if (action === "CANCEL") setCancelError(message);
    } finally {
      setBusy(null);
    }
  }

  function submitResults() {
    if (!order) return;
    const missing = order.items.filter((i) => !(drafts[i.id]?.value ?? "").trim());
    if (missing.length > 0) {
      setActionError(`Enter a result for: ${missing.map((m) => m.testName).join(", ")}.`);
      return;
    }
    const results = order.items.map((i) => {
      const draft = drafts[i.id];
      return {
        itemId: i.id,
        resultValue: (draft?.value ?? "").trim(),
        resultUnit: i.resultUnit,
        referenceRange: draft?.range?.trim() || i.referenceRange || undefined,
        flag: (draft?.flag || undefined) as ResultFlag | undefined,
      };
    });
    void transition("SUBMIT_RESULTS", { results }, (updated) => `Results submitted for ${updated.orderNumber} — awaiting pathologist verification.`);
  }

  function releaseReport() {
    void transition("RELEASE", { reviewNote: reviewNote.trim() || undefined }, (updated) => `Report ${updated.reportCode ?? ""} verified and released to the patient.`);
  }

  function rejectReport() {
    if (rejectReason.trim().length < 3) {
      setActionError("Explain what needs to be corrected (at least 3 characters).");
      return;
    }
    void transition("REJECT", { rejectionReason: rejectReason.trim() }, (updated) => `Order ${updated.orderNumber} returned to the lab for correction.`);
  }

  function cancelOrder() {
    if (cancelReason.trim().length < 3) {
      setCancelError("Please provide a cancellation reason (at least 3 characters).");
      return;
    }
    setCancelError(null);
    void transition("CANCEL", { reason: cancelReason.trim() }, (updated) => `Order ${updated.orderNumber} cancelled and its unpaid invoice was cancelled too.`);
  }

  if (isLoading && !order) {
    return (
      <div>
        <Link href="/lab" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Back to worklist</Link>
        <LoadingBlock label="Loading order…" />
      </div>
    );
  }
  if (error || !order) {
    return (
      <div>
        <Link href="/lab" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Back to worklist</Link>
        <Alert tone="red" title="Could not open this lab order">
          {errorMessage(error)}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button>
        </Alert>
      </div>
    );
  }

  const stageIndex = order.status === "CANCELLED" ? -1 : order.status === "ORDERED" ? 0 : order.status === "SAMPLE_COLLECTED" ? 1 : order.status === "IN_PROGRESS" ? 2 : order.status === "AWAITING_REVIEW" ? 3 : 4;
  const isSubmitter = order.submittedById === user.id;
  const canCancel = canSeeInvoiceLink && order.status === "ORDERED";

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/lab" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> Back to worklist
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {order.status === "RELEASED" && (
            <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print report</Button>
          )}
          {canCancel && (
            <Button variant="dangerOutline" onClick={() => { setCancelError(null); setCancelReason(""); setCancelOpen(true); }}>
              <Ban className="h-4 w-4" /> Cancel order
            </Button>
          )}
          <Button variant="outline" size="icon" onClick={() => void mutate()} loading={isValidating} aria-label="Refresh order" title="Refresh"><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Diagnostic order</p>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight text-slate-900">
            {order.orderNumber} <LabStatusBadge status={order.status} />
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {order.branch.name} · created {formatDateTime(order.createdAt)} by {order.people.createdBy}
            {order.status !== "CANCELLED" && <> · version v{order.version}</>}
          </p>
        </div>
      </div>

      {actionError && (
        <Alert tone="red" title="Action not completed" className="mb-5">
          {actionError}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        {/* Main column */}
        <div className="space-y-6">
          {order.status === "CANCELLED" ? (
            <Card>
              <div className="flex items-start gap-3 p-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500"><Ban className="h-5 w-5" /></span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">This lab order was cancelled</p>
                  <p className="mt-1 text-sm text-slate-600">No sample was processed. The linked invoice was cancelled as well (or was already cancelled/refunded before the order was cancelled).</p>
                  {order.invoice && (
                    <p className="mt-2 text-sm text-slate-600">Invoice <span className="font-medium text-slate-900">{order.invoice.invoiceNumber}</span> · <InvoiceStatusBadge status={order.invoice.status} /></p>
                  )}
                </div>
              </div>
            </Card>
          ) : (
            <>
              {/* Workflow stepper */}
              <Card className="p-5">
                <ol className="grid gap-3 sm:grid-cols-5">
                  {stages.map((stage, index) => {
                    const done = index < stageIndex;
                    const current = index === stageIndex;
                    return (
                      <li key={stage.label} className={cn("relative rounded-xl border px-3 py-3", done && "border-emerald-200 bg-emerald-50/50", current && "border-brand-400 bg-brand-50 ring-1 ring-brand-200", !done && !current && "border-slate-200 bg-slate-50/60")}>
                        <div className="flex items-center gap-2">
                          <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", done ? "bg-emerald-600 text-white" : current ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-500")}>
                            {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                          </span>
                          <p className={cn("text-xs font-semibold leading-tight", current ? "text-brand-900" : done ? "text-emerald-900" : "text-slate-500")}>{stage.label}</p>
                        </div>
                        <div className="mt-2 text-[11px] leading-relaxed text-slate-500">
                          {stage.at ? (
                            <>
                              <p className="font-medium text-slate-700">{formatDateTime(stage.at)}</p>
                              {stage.by && <p>{index === 4 ? "Verified by" : index === 3 ? "Submitted by" : index === 1 ? "Collected by" : "By"} {stage.by}</p>}
                              {stage.extra && <p className="mt-0.5 font-mono text-[10px] text-slate-500">{stage.extra}</p>}
                            </>
                          ) : (
                            <p>{current ? "In progress…" : "Pending"}</p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </Card>

              {/* Action / results area */}
              <Card>
                {isLabTech && order.status === "ORDERED" && (
                  <>
                    <CardHeader title="Sample collection" subtitle="Ordered tests cannot enter the lab until the invoice is paid in full." />
                    <div className="p-5">
                      {invoicePaid ? (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="text-sm text-slate-600">
                            Payment confirmed ({formatMoney(order.invoice!.total)} paid). Collect the sample, attach the generated barcode, and hand it to processing.
                          </p>
                          <Button loading={busy === "COLLECT_SAMPLE"} onClick={() => void transition("COLLECT_SAMPLE", {}, (o) => `Sample collected for ${o.orderNumber} · barcode ${o.sampleBarcode ?? ""}`)}>
                            <Check className="h-4 w-4" /> Collect sample
                          </Button>
                        </div>
                      ) : (
                        <Alert tone="amber" icon={Lock} title="Sample collection blocked — payment pending">
                          <p>
                            Invoice <span className="font-semibold">{order.invoice?.invoiceNumber}</span> has{" "}
                            <span className="font-semibold">{formatMoney(order.invoice?.balanceDue ?? 0, { exact: true })}</span> outstanding
                            (paid {formatMoney(order.invoice?.paidAmount ?? 0)} of {formatMoney(order.invoice?.total ?? 0)}). The lab cannot accept this sample until the full amount is collected at reception.
                          </p>
                          {canSeeInvoiceLink && order.invoice && (
                            <Link href={`/invoices/${order.invoice.id}`} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-900 underline">
                              Open invoice to collect payment <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                        </Alert>
                      )}
                    </div>
                  </>
                )}

                {isLabTech && order.status === "SAMPLE_COLLECTED" && (
                  <>
                    <CardHeader title="Process the sample" subtitle={`Sample ${order.sampleBarcode ?? ""} collected ${formatDateTime(order.collectedAt)}`} />
                    <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-sm text-slate-600">Start processing when the analyser run begins. The order will appear as “Processing” on the worklist.</p>
                      <Button loading={busy === "START_PROCESSING"} onClick={() => void transition("START_PROCESSING", {}, (o) => `Processing started for ${o.orderNumber}.`)}>
                        <FlaskConical className="h-4 w-4" /> Start processing
                      </Button>
                    </div>
                  </>
                )}

                {isLabTech && order.status === "IN_PROGRESS" && (
                  <>
                    <CardHeader title="Enter test results" subtitle="Every test needs a result. Submitting sends the order to a pathologist for verification — you cannot release it yourself." />
                    <div className="space-y-4 p-5">
                      {order.rejectionReason && (
                        <Alert tone="red" icon={Undo2} title="Returned by the pathologist for correction">
                          {order.rejectionReason}
                        </Alert>
                      )}
                      <div className="space-y-3">
                        {order.items.map((item) => {
                          const draft = drafts[item.id] ?? { value: "", flag: "", range: item.referenceRange ?? "" };
                          const update = (patch: Partial<ResultDraft>) => setDrafts((prev) => ({ ...prev, [item.id]: { ...draft, ...patch } }));
                          return (
                            <div key={item.id} className="rounded-xl border border-slate-200 p-4">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <div>
                                  <p className="text-sm font-semibold text-slate-900">{item.testName}</p>
                                  <p className="text-xs text-slate-500">{item.testCode} · {item.resultUnit ? `Unit: ${item.resultUnit}` : "No unit"} · {formatMoney(item.price)}</p>
                                </div>
                              </div>
                              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_150px_1fr]">
                                <Field label="Result value" htmlFor={`result-${item.id}`} required>
                                  <input
                                    id={`result-${item.id}`}
                                    className="input"
                                    value={draft.value}
                                    onChange={(e) => update({ value: e.target.value })}
                                    placeholder={item.resultUnit ? `e.g. value in ${item.resultUnit}` : "Enter result"}
                                    maxLength={200}
                                    autoComplete="off"
                                  />
                                </Field>
                                <Field label="Flag" htmlFor={`flag-${item.id}`}>
                                  <Select id={`flag-${item.id}`} value={draft.flag} onChange={(e) => update({ flag: e.target.value })}>
                                    <option value="">Not set</option>
                                    {RESULT_FLAGS.map((f) => <option key={f} value={f}>{RESULT_FLAG_LABELS[f]}</option>)}
                                  </Select>
                                </Field>
                                <Field label="Reference range" htmlFor={`range-${item.id}`}>
                                  <input id={`range-${item.id}`} className="input" value={draft.range} onChange={(e) => update({ range: e.target.value })} placeholder="Reference range" maxLength={120} />
                                </Field>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs text-slate-500">Need to add a test? Cancel this order (before collection completes) and create a new one.</p>
                        <Button loading={busy === "SUBMIT_RESULTS"} onClick={submitResults}>
                          <Send className="h-4 w-4" /> Submit results for review
                        </Button>
                      </div>
                    </div>
                  </>
                )}

                {isPathologist && order.status === "AWAITING_REVIEW" && (
                  <>
                    <CardHeader title="Pathologist verification" subtitle="Check every value against the sample and reference range before releasing the report." />
                    <div className="space-y-4 p-5">
                      {isSubmitter ? (
                        <Alert tone="amber" icon={ShieldAlert} title="Separation of duties">
                          You entered these results. Another pathologist must verify and release this report — ask a colleague to sign in and review it.
                        </Alert>
                      ) : (
                        <>
                          <ResultsTable order={order} />
                          <Field label="Pathologist's note (optional — printed on the report)" htmlFor="review-note">
                            <Textarea id="review-note" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Borderline cholesterol — advise lifestyle changes and repeat in 3 months." />
                          </Field>
                          {rejectMode ? (
                            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                              <Field label="What needs to be corrected?" htmlFor="reject-reason" required>
                                <Textarea id="reject-reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. HbA1c value looks like a unit error — please re-check against the analyser printout." />
                              </Field>
                              <div className="mt-3 flex flex-wrap gap-2">
                                <Button variant="danger" loading={busy === "REJECT"} onClick={rejectReport}><Undo2 className="h-4 w-4" /> Confirm return to lab</Button>
                                <Button variant="outline" onClick={() => setRejectMode(false)} disabled={busy === "REJECT"}>Cancel</Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                              <Button variant="dangerOutline" onClick={() => setRejectMode(true)}><Undo2 className="h-4 w-4" /> Return for correction</Button>
                              <Button variant="success" loading={busy === "RELEASE"} onClick={releaseReport}><ClipboardCheck className="h-4 w-4" /> Verify &amp; release report</Button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </>
                )}

                {isLabTech && order.status === "AWAITING_REVIEW" && (
                  <>
                    <CardHeader title="Awaiting pathologist verification" subtitle="The report becomes visible to the patient only after a pathologist releases it." />
                    <div className="space-y-4 p-5">
                      <ResultsTable order={order} />
                    </div>
                  </>
                )}

                {order.status === "AWAITING_REVIEW" && !isPathologist && !isLabTech && (
                  <div className="flex items-start gap-3 p-5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600"><ClipboardCheck className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900">Awaiting pathologist verification</p>
                      <p className="mt-1 text-sm text-slate-600">Results were submitted {order.submittedAt ? formatDateTime(order.submittedAt) : ""} and are hidden from the patient until a pathologist verifies and releases them.</p>
                      <div className="mt-4"><ResultsTable order={order} /></div>
                    </div>
                  </div>
                )}

                {order.status === "ORDERED" && !isLabTech && (
                  <>
                    <CardHeader title="Ordered tests" subtitle="Waiting for the laboratory to collect the sample." />
                    <div className="space-y-4 p-5">
                      {!invoicePaid && (
                        <Alert tone="amber" icon={Lock} title="Payment pending — collection is blocked">
                          Invoice <span className="font-semibold">{order.invoice?.invoiceNumber}</span> has {formatMoney(order.invoice?.balanceDue ?? 0, { exact: true })} outstanding. Sample collection cannot start until it is paid in full.
                          {canSeeInvoiceLink && order.invoice && (
                            <Link href={`/invoices/${order.invoice.id}`} className="ml-1 font-semibold underline">Open invoice →</Link>
                          )}
                        </Alert>
                      )}
                      {invoicePaid && <Alert tone="green" title="Paid — ready for sample collection">The laboratory has been notified and can collect the sample.</Alert>}
                      <OrderedTestsTable order={order} />
                    </div>
                  </>
                )}

                {(order.status === "SAMPLE_COLLECTED" || order.status === "IN_PROGRESS") && !isLabTech && (
                  <>
                    <CardHeader title="Laboratory processing" subtitle="The sample is with the lab; results will be submitted for pathologist review." />
                    <div className="space-y-4 p-5">
                      <OrderedTestsTable order={order} />
                    </div>
                  </>
                )}

                {order.status === "RELEASED" && !isPathologist && !isLabTech && (
                  <>
                    <CardHeader title="Verified & released" subtitle="The report below is final and visible to the patient in their portal." action={<Badge tone="green" dot>Released</Badge>} />
                    <div className="p-5 text-sm text-slate-600">
                      Verified by <span className="font-medium text-slate-900">{order.people.reviewedBy ?? "—"}</span> on {formatDateTime(order.releasedAt)}.
                      {order.reviewNote && <p className="mt-2 rounded-xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">{order.reviewNote}</p>}
                    </div>
                  </>
                )}
              </Card>
            </>
          )}

          {order.status === "RELEASED" && <ReportDocument order={order} />}
        </div>

        {/* Side column */}
        <div className="space-y-6">
          <Card className="p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Patient</p>
            <Link href={`/patients/${order.patient.id}`} className="mt-1.5 block text-lg font-semibold text-slate-900 hover:text-brand-700 hover:underline">{order.patient.fullName}</Link>
            <p className="text-xs text-slate-500">{order.patient.mrn} · {order.patient.phone}</p>
            <p className="mt-1 text-xs text-slate-500">{ageFromDob(order.patient.dateOfBirth)} yrs · {GENDER_LABELS[order.patient.gender]} · DOB {formatDate(order.patient.dateOfBirth)}{order.patient.bloodGroup ? ` · ${order.patient.bloodGroup}` : ""}</p>
            {order.patient.allergies && (
              <p className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Allergies: {order.patient.allergies}</p>
            )}
            <Link href={`/patients/${order.patient.id}`} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Open patient record <ExternalLink className="h-3 w-3" /></Link>
          </Card>

          <Card>
            <CardHeader title="Invoice & payment" subtitle="Sample collection requires a fully paid invoice" />
            <div className="p-5">
              {order.invoice ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    {canSeeInvoiceLink ? (
                      <Link href={`/invoices/${order.invoice.id}`} className="text-sm font-semibold text-brand-700 hover:underline">{order.invoice.invoiceNumber}</Link>
                    ) : (
                      <span className="text-sm font-semibold text-slate-900">{order.invoice.invoiceNumber}</span>
                    )}
                    <InvoiceStatusBadge status={order.invoice.status} />
                  </div>
                  <dl className="mt-3 space-y-1.5 text-sm">
                    {order.invoice.items.map((line) => (
                      <div key={line.id} className="flex justify-between gap-3 text-xs text-slate-600">
                        <dt className="min-w-0 truncate">{line.description}</dt>
                        <dd className="shrink-0">{formatMoney(line.lineTotal)}</dd>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-slate-100 pt-2 text-slate-700"><dt>Total</dt><dd className="font-medium">{formatMoney(order.invoice.total)}</dd></div>
                    <div className="flex justify-between text-slate-700"><dt>Paid</dt><dd>{formatMoney(order.invoice.paidAmount)}</dd></div>
                    {order.invoice.status !== "CANCELLED" && order.invoice.balanceDue > 0 && (
                      <div className="flex justify-between font-semibold text-rose-600"><dt>Balance due</dt><dd>{formatMoney(order.invoice.balanceDue)}</dd></div>
                    )}
                  </dl>
                  {order.invoice.payments.length > 0 && (
                    <div className="mt-3 border-t border-slate-100 pt-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Payments</p>
                      <ul className="mt-1.5 space-y-1.5">
                        {order.invoice.payments.map((p) => (
                          <li key={p.id} className="flex items-center justify-between gap-2 text-xs text-slate-600">
                            <span>{p.receiptNumber} · {p.method} · {formatDateTime(p.paidAt)}</span>
                            <span className="font-medium text-slate-800">{formatMoney(p.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {canSeeInvoiceLink && (
                    <Link href={`/invoices/${order.invoice.id}`} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
                      Open invoice, collect payment or refunds <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-500">No invoice is linked to this order.</p>
              )}
            </div>
          </Card>

          <Card className="p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Referral & notes</p>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Referred by</dt><dd className="text-right font-medium text-slate-800">{order.doctor ? `Dr. ${order.doctor.fullName}` : "Walk-in / desk"}</dd></div>
              {order.doctor && <div className="flex justify-between gap-3"><dt className="text-slate-500">Specialty</dt><dd className="text-right text-slate-700">{order.doctor.specialization}</dd></div>}
              <div className="flex justify-between gap-3"><dt className="text-slate-500">Ordered at</dt><dd className="text-right text-slate-700">{order.branch.name.replace("MediFlow ", "")}</dd></div>
              {order.appointment && <div className="flex justify-between gap-3"><dt className="text-slate-500">Visit</dt><dd className="text-right text-slate-700">{formatDate(order.appointment.appointmentDate)} · token #{order.appointment.tokenNumber}</dd></div>}
              {order.collectedAt && <div className="flex justify-between gap-3"><dt className="text-slate-500">Collected</dt><dd className="text-right text-slate-700">{formatTime(order.collectedAt)} · {order.people.collectedBy}</dd></div>}
            </dl>
            {order.notes && <p className="mt-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-700">{order.notes}</p>}
          </Card>
        </div>
      </div>

      {cancelOpen && (
        <Modal
          open
          onClose={() => setCancelOpen(false)}
          title="Cancel this lab order?"
          description={`${order.orderNumber} · ${order.patient.fullName}`}
          size="sm"
          footer={
            <>
              <Button variant="outline" onClick={() => setCancelOpen(false)} disabled={busy === "CANCEL"}>Keep order</Button>
              <Button variant="danger" loading={busy === "CANCEL"} onClick={cancelOrder}>Cancel order</Button>
            </>
          }
        >
          <div className="space-y-3">
            {cancelError && <Alert tone="red">{cancelError}</Alert>}
            <p className="text-sm text-slate-600">Only orders that have not been collected can be cancelled. If the invoice is unpaid it is cancelled together with the order; if any payment was recorded, refund the invoice first.</p>
            <Field label="Reason" htmlFor="cancel-order-reason" required>
              <Textarea id="cancel-order-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={2} maxLength={300} placeholder="e.g. Ordered by mistake — replaced with a different panel" />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ResultsTable({ order }: { order: LabOrderDetail }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[560px] text-left">
        <thead className="bg-slate-50/80">
          <tr>
            <th className="th">Test</th>
            <th className="th">Result</th>
            <th className="th">Reference range</th>
            <th className="th">Flag</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {order.items.map((item) => (
            <tr key={item.id}>
              <td className="td"><p className="font-medium text-slate-900">{item.testName}</p><p className="text-xs text-slate-400">{item.testCode}{item.enteredBy ? ` · entered by ${item.enteredBy}` : ""}</p></td>
              <td className="td"><span className="font-semibold text-slate-900">{item.resultValue ?? "—"}</span> <span className="text-xs text-slate-500">{item.resultUnit ?? ""}</span></td>
              <td className="td text-xs text-slate-600">{item.referenceRange ?? "—"}</td>
              <td className="td"><FlagBadge flag={item.flag} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrderedTestsTable({ order }: { order: LabOrderDetail }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[420px] text-left">
        <thead className="bg-slate-50/80">
          <tr>
            <th className="th">Test</th>
            <th className="th">Code</th>
            <th className="th">Reference range</th>
            <th className="th text-right">Price</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {order.items.map((item) => (
            <tr key={item.id}>
              <td className="td font-medium text-slate-900">{item.testName}</td>
              <td className="td text-xs text-slate-500">{item.testCode}</td>
              <td className="td text-xs text-slate-600">{item.referenceRange ?? "—"}</td>
              <td className="td text-right">{formatMoney(item.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

void CheckCircle2;
