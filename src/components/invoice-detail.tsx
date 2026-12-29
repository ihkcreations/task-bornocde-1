"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  ArrowLeft,
  Ban,
  CreditCard,
  ExternalLink,
  Percent,
  Printer,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast";
import {
  Alert,
  Button,
  Field,
  Input,
  InvoiceStatusBadge,
  LoadingBlock,
  Modal,
  Select,
  Textarea,
} from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/client";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PAYMENT_REFERENCE_HINT, type PaymentMethod } from "@/lib/constants";
import { formatDate, formatDateTime, formatMoney, formatSlotRange } from "@/lib/format";
import type { InvoiceDetail } from "@/lib/types";

export function InvoiceDetailView({ id, portal = false }: { id: string; portal?: boolean }) {
  const user = useSession();
  const { data, error, isLoading, mutate } = useSWR<{ invoice: InvoiceDetail }>(`/api/invoices/${id}`, { refreshInterval: 30000 });
  const invoice = data?.invoice;

  const canManage = !portal && (user.role === "ADMIN" || user.role === "RECEPTIONIST");
  const [payOpen, setPayOpen] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const backHref = portal ? "/portal/invoices" : "/invoices";
  const backLabel = portal ? "My invoices" : "Billing & finance";

  function onUpdated(updated: InvoiceDetail) {
    void mutate({ invoice: updated }, { revalidate: false });
    setPayOpen(false);
    setDiscountOpen(false);
    setRefundOpen(false);
    setCancelOpen(false);
  }

  if (isLoading && !invoice) {
    return (
      <div>
        <Link href={backHref} className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> {backLabel}</Link>
        <LoadingBlock label="Loading invoice…" />
      </div>
    );
  }
  if (error || !invoice) {
    return (
      <div>
        <Link href={backHref} className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> {backLabel}</Link>
        <Alert tone="red" title="Could not open this invoice">{errorMessage(error)}</Alert>
      </div>
    );
  }

  const isCancelled = invoice.status === "CANCELLED";

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> {backLabel}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print / Save PDF</Button>
          {canManage && !isCancelled && invoice.balanceDue > 0 && (
            <Button onClick={() => setPayOpen(true)}><CreditCard className="h-4 w-4" /> Record payment</Button>
          )}
          {canManage && !isCancelled && invoice.paidAmount === 0 && (
            <Button variant="outline" onClick={() => setDiscountOpen(true)}><Percent className="h-4 w-4" /> {invoice.discountAmount > 0 ? "Edit discount" : "Apply discount"}</Button>
          )}
          {canManage && !isCancelled && invoice.paidAmount > 0 && (
            <Button variant="outline" onClick={() => setRefundOpen(true)}><RotateCcw className="h-4 w-4" /> Record refund</Button>
          )}
          {canManage && !isCancelled && (
            <Button variant="dangerOutline" onClick={() => setCancelOpen(true)}><Ban className="h-4 w-4" /> Cancel invoice</Button>
          )}
        </div>
      </div>

      {/* Printable invoice document */}
      <article className="print-area overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card">
        <header className="border-b-2 border-brand-700 px-6 py-5 sm:px-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xl font-semibold tracking-tight text-brand-800">MediFlow</p>
              <p className="mt-0.5 text-xs font-medium text-slate-600">{invoice.branch.name}</p>
              <p className="mt-0.5 max-w-xs text-xs leading-relaxed text-slate-500">{invoice.branch.address} · {invoice.branch.phone}</p>
            </div>
            <div className="text-right text-xs text-slate-600">
              <p className="text-sm font-semibold uppercase tracking-wider text-slate-800">Invoice</p>
              <p className="mt-1">Invoice no: <span className="font-semibold text-slate-900">{invoice.invoiceNumber}</span></p>
              <p>Issued: {formatDateTime(invoice.createdAt)}</p>
              <p className="mt-1"><InvoiceStatusBadge status={invoice.status} /></p>
            </div>
          </div>
        </header>

        {isCancelled && (
          <div className="border-b border-rose-200 bg-rose-50 px-6 py-3 text-sm text-rose-800 sm:px-8">
            <span className="font-semibold">Cancelled invoice.</span> {invoice.cancellationReason ?? "This invoice was cancelled."}
            {invoice.cancelledAt ? ` · ${formatDateTime(invoice.cancelledAt)}` : ""}{invoice.cancelledBy ? ` · by ${invoice.cancelledBy}` : ""}
          </div>
        )}

        <section className="grid gap-x-8 gap-y-3 border-b border-slate-200 px-6 py-5 text-sm sm:grid-cols-2 sm:px-8">
          <dl className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Billed to</p>
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-xs text-slate-500">Patient</dt><dd className="font-semibold text-slate-900">{invoice.patient.fullName}</dd></div>
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-xs text-slate-500">Patient ID</dt><dd className="text-slate-700">{invoice.patient.mrn}</dd></div>
            <div className="flex gap-2"><dt className="w-24 shrink-0 text-xs text-slate-500">Mobile</dt><dd className="text-slate-700">{invoice.patient.phone}</dd></div>
            {invoice.patient.address && <div className="flex gap-2"><dt className="w-24 shrink-0 text-xs text-slate-500">Address</dt><dd className="text-slate-700">{invoice.patient.address}</dd></div>}
          </dl>
          <dl className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Service</p>
            {invoice.appointment && (
              <>
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-xs text-slate-500">Consultation</dt><dd className="text-slate-700">Dr. {invoice.appointment.doctorName} ({invoice.appointment.specialization})</dd></div>
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-xs text-slate-500">Visit</dt><dd className="text-slate-700">{formatDate(invoice.appointment.appointmentDate, "weekday")} · {formatSlotRange(invoice.appointment.slotStart)} · token #{invoice.appointment.tokenNumber}</dd></div>
              </>
            )}
            {invoice.labOrder && (
              <>
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-xs text-slate-500">Lab order</dt><dd className="text-slate-700">{invoice.labOrder.orderNumber}{invoice.labOrder.doctorName ? ` · referred by Dr. ${invoice.labOrder.doctorName}` : ""}</dd></div>
                <div className="flex gap-2"><dt className="w-24 shrink-0 text-xs text-slate-500">Tests</dt><dd className="text-slate-700">{invoice.labOrder.tests.join(", ")}</dd></div>
              </>
            )}
            {!invoice.appointment && !invoice.labOrder && <p className="text-xs text-slate-500">General services</p>}
          </dl>
        </section>

        <section className="px-6 py-5 sm:px-8">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-300">
                  <th className="py-2 pr-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Description</th>
                  <th className="py-2 pr-4 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">Qty</th>
                  <th className="py-2 pr-4 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">Unit price</th>
                  <th className="py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoice.items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-4 text-slate-800">{item.description}</td>
                    <td className="py-2.5 pr-4 text-right text-slate-600">{item.quantity}</td>
                    <td className="py-2.5 pr-4 text-right text-slate-600">{formatMoney(item.unitPrice)}</td>
                    <td className="py-2.5 text-right font-medium text-slate-900">{formatMoney(item.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 flex justify-end">
            <dl className="w-full max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between gap-6 text-slate-600"><dt>Subtotal</dt><dd>{formatMoney(invoice.subtotal, { exact: true })}</dd></div>
              {invoice.discountAmount > 0 && (
                <div className="flex justify-between gap-6 text-emerald-700"><dt>Discount{invoice.discountReason ? ` (${invoice.discountReason})` : ""}</dt><dd>− {formatMoney(invoice.discountAmount, { exact: true })}</dd></div>
              )}
              <div className="flex justify-between gap-6 border-t border-slate-200 pt-1.5 font-semibold text-slate-900"><dt>Total</dt><dd>{formatMoney(invoice.total, { exact: true })}</dd></div>
              <div className="flex justify-between gap-6 text-slate-600"><dt>Paid</dt><dd>{formatMoney(invoice.paidAmount, { exact: true })}</dd></div>
              {!isCancelled && (
                <div className={`flex justify-between gap-6 rounded-lg px-2 py-1.5 font-semibold ${invoice.balanceDue > 0 ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>
                  <dt>{invoice.balanceDue > 0 ? "Balance due" : "Settled in full"}</dt>
                  <dd>{formatMoney(invoice.balanceDue, { exact: true })}</dd>
                </div>
              )}
              {invoice.refundedAmount > 0 && <div className="flex justify-between gap-6 text-xs text-slate-500"><dt>Refunds issued (cumulative)</dt><dd>{formatMoney(invoice.refundedAmount, { exact: true })}</dd></div>}
            </dl>
          </div>
        </section>

        {(invoice.payments.length > 0 || invoice.refunds.length > 0) && (
          <section className="grid gap-6 border-t border-slate-200 px-6 py-5 sm:grid-cols-2 sm:px-8">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Payments received</p>
              {invoice.payments.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No payments recorded.</p>
              ) : (
                <table className="mt-2 w-full text-left text-xs">
                  <thead><tr className="border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-400"><th className="py-1.5 pr-2 font-semibold">Receipt</th><th className="py-1.5 pr-2 font-semibold">Date & method</th><th className="py-1.5 pr-2 font-semibold">Received by</th><th className="py-1.5 text-right font-semibold">Amount</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-1.5 pr-2 font-medium text-slate-800">{p.receiptNumber}</td>
                        <td className="py-1.5 pr-2 text-slate-600">{formatDate(p.paidAt.slice(0, 10))} · {PAYMENT_METHOD_LABELS[p.method]}{p.reference ? ` · ${p.reference}` : ""}</td>
                        <td className="py-1.5 pr-2 text-slate-600">{p.receivedBy}</td>
                        <td className="py-1.5 text-right font-medium text-slate-900">{formatMoney(p.amount, { exact: true })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Refunds</p>
              {invoice.refunds.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No refunds issued.</p>
              ) : (
                <table className="mt-2 w-full text-left text-xs">
                  <thead><tr className="border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-400"><th className="py-1.5 pr-2 font-semibold">Refund</th><th className="py-1.5 pr-2 font-semibold">Date & reason</th><th className="py-1.5 pr-2 font-semibold">Issued by</th><th className="py-1.5 text-right font-semibold">Amount</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.refunds.map((r) => (
                      <tr key={r.id}>
                        <td className="py-1.5 pr-2 font-medium text-slate-800">{r.refundNumber}</td>
                        <td className="py-1.5 pr-2 text-slate-600">{formatDate(r.refundedAt.slice(0, 10))} · {PAYMENT_METHOD_LABELS[r.method]} · {r.reason}</td>
                        <td className="py-1.5 pr-2 text-slate-600">{r.refundedBy}</td>
                        <td className="py-1.5 text-right font-medium text-rose-700">{formatMoney(r.amount, { exact: true })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        <footer className="border-t border-slate-200 bg-slate-50 px-6 py-4 text-[11px] leading-relaxed text-slate-500 sm:px-8">
          Computer-generated invoice issued by {invoice.createdBy ?? "MediFlow"} · {invoice.branch.name} · Paid amounts are held against this invoice until refunded or cancelled. MediFlow is a fictional demonstration clinic — all names and amounts are sample data.
        </footer>
      </article>

      {/* Context links under the document */}
      {!portal && (
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {invoice.appointment && (
            <Link href={`/appointments?date=${invoice.appointment.appointmentDate}`} className="inline-flex items-center gap-1.5 font-medium text-brand-700 hover:underline">
              <ExternalLink className="h-3.5 w-3.5" /> Appointment on {formatDate(invoice.appointment.appointmentDate)}
            </Link>
          )}
          {invoice.labOrder && (
            <Link href={`/lab/${invoice.labOrder.id}`} className="inline-flex items-center gap-1.5 font-medium text-brand-700 hover:underline">
              <ExternalLink className="h-3.5 w-3.5" /> Lab order {invoice.labOrder.orderNumber}
            </Link>
          )}
          <Link href={`/patients/${invoice.patient.id}`} className="inline-flex items-center gap-1.5 font-medium text-brand-700 hover:underline">
            <ExternalLink className="h-3.5 w-3.5" /> Patient record
          </Link>
        </div>
      )}

      {/* Explain the payment gate for related lab orders */}
      {!portal && invoice.labOrder && invoice.labOrder.status === "ORDERED" && invoice.status !== "PAID" && invoice.status !== "CANCELLED" && (
        <Alert tone="amber" icon={Wallet} className="mt-4" title="Sample collection is waiting on this invoice">
          The lab cannot collect the sample for {invoice.labOrder.orderNumber} until this invoice is fully paid. Record the payment here, or cancel/refund the invoice to cancel the order.
        </Alert>
      )}

      {payOpen && <PaymentModal invoice={invoice} onClose={() => setPayOpen(false)} onUpdated={onUpdated} />}
      {discountOpen && <DiscountModal invoice={invoice} onClose={() => setDiscountOpen(false)} onUpdated={onUpdated} />}
      {refundOpen && <RefundModal invoice={invoice} onClose={() => setRefundOpen(false)} onUpdated={onUpdated} />}
      {cancelOpen && <CancelInvoiceModal invoice={invoice} onClose={() => setCancelOpen(false)} onUpdated={onUpdated} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Payment modal
// ---------------------------------------------------------------------------
function PaymentModal({ invoice, onClose, onUpdated }: { invoice: InvoiceDetail; onClose: () => void; onUpdated: (invoice: InvoiceDetail) => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState(String(invoice.balanceDue));
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setError(null);
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a payment amount greater than zero.");
      return;
    }
    setSaving(true);
    try {
      const result = await apiFetch<{ invoice: InvoiceDetail }>(`/api/invoices/${invoice.id}/payments`, {
        method: "POST",
        body: { amount: value, method, reference: reference.trim() || undefined, note: note.trim() || undefined },
      });
      toast.success(`Payment of ${formatMoney(value, { exact: true })} recorded · receipt ${result.invoice.payments[0]?.receiptNumber ?? ""}`);
      onUpdated(result.invoice);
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
      title="Record payment"
      description={`${invoice.invoiceNumber} · ${invoice.patient.fullName} · balance due ${formatMoney(invoice.balanceDue, { exact: true })}`}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void submit()} loading={saving}>Record payment</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="red" title="Payment not recorded">{error}</Alert>}
        <Field label="Amount (BDT)" htmlFor="pay-amount" required hint={`Cannot exceed the outstanding balance of ${formatMoney(invoice.balanceDue, { exact: true })}.`}>
          <Input id="pay-amount" type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setAmount(String(invoice.balanceDue))}>Full balance · {formatMoney(invoice.balanceDue)}</Button>
          <Button size="sm" variant="outline" onClick={() => setAmount(String(Math.round((invoice.balanceDue / 2) * 100) / 100))}>Half · {formatMoney(invoice.balanceDue / 2)}</Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Method" htmlFor="pay-method" required>
            <Select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
            </Select>
          </Field>
          <Field label="Reference (optional)" htmlFor="pay-ref" hint={PAYMENT_REFERENCE_HINT[method]}>
            <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} placeholder={method === "CASH" ? "—" : "Transaction / slip reference"} />
          </Field>
        </div>
        <Field label="Note (optional)" htmlFor="pay-note">
          <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Internal note for the cash drawer / audit trail" />
        </Field>
        <p className="text-xs leading-relaxed text-slate-500">
          Payments are recorded in a database transaction with a row lock. Overpayment is rejected, partial payments are allowed, and the invoice is marked paid automatically when the balance reaches zero. Mobile banking and card payments are simulated — no real gateway is contacted.
        </p>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Discount modal
// ---------------------------------------------------------------------------
function DiscountModal({ invoice, onClose, onUpdated }: { invoice: InvoiceDetail; onClose: () => void; onUpdated: (invoice: InvoiceDetail) => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState(String(invoice.discountAmount || ""));
  const [reason, setReason] = useState(invoice.discountReason ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const discount = Number(amount || 0);
  const newTotal = Math.max(0, invoice.subtotal - (Number.isFinite(discount) ? discount : 0));

  async function submit() {
    setError(null);
    const value = Number(amount || 0);
    if (!Number.isFinite(value) || value < 0) {
      setError("Enter a valid discount amount (0 or more).");
      return;
    }
    setSaving(true);
    try {
      const result = await apiFetch<{ invoice: InvoiceDetail }>(`/api/invoices/${invoice.id}/discount`, {
        method: "POST",
        body: { discountAmount: value, reason: reason.trim() || undefined },
      });
      toast.success(value > 0 ? `Discount of ${formatMoney(value, { exact: true })} applied.` : "Discount removed from the invoice.");
      onUpdated(result.invoice);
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
      title={invoice.discountAmount > 0 ? "Edit discount" : "Apply discount"}
      description={`${invoice.invoiceNumber} · subtotal ${formatMoney(invoice.subtotal, { exact: true })} · discounts are only possible before any payment is recorded`}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void submit()} loading={saving}>{discount > 0 ? "Save discount" : "Remove discount"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="red" title="Discount not applied">{error}</Alert>}
        <Field label="Discount amount (BDT)" htmlFor="discount-amount" required hint="Set to 0 to remove an existing discount.">
          <Input id="discount-amount" type="number" inputMode="decimal" min="0" max={invoice.subtotal} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Reason" htmlFor="discount-reason" required={discount > 0} hint="Required for a non-zero discount and stored in the audit trail.">
          <Input id="discount-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Staff welfare / management-approved concession" />
        </Field>
        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney(invoice.subtotal, { exact: true })}</span></div>
          <div className="flex justify-between text-emerald-700"><span>Discount</span><span>− {formatMoney(Number.isFinite(discount) ? discount : 0, { exact: true })}</span></div>
          <div className="mt-1 flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900"><span>New total</span><span>{formatMoney(newTotal, { exact: true })}</span></div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Refund modal
// ---------------------------------------------------------------------------
function RefundModal({ invoice, onClose, onUpdated }: { invoice: InvoiceDetail; onClose: () => void; onUpdated: (invoice: InvoiceDetail) => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState(String(invoice.paidAmount));
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setError(null);
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a refund amount greater than zero.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Please provide a refund reason (at least 3 characters).");
      return;
    }
    setSaving(true);
    try {
      const result = await apiFetch<{ invoice: InvoiceDetail }>(`/api/invoices/${invoice.id}/refunds`, {
        method: "POST",
        body: { amount: value, reason: reason.trim(), method },
      });
      toast.success(`Refund of ${formatMoney(value, { exact: true })} issued · ${result.invoice.refunds[0]?.refundNumber ?? ""}`);
      onUpdated(result.invoice);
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
      title="Record refund"
      description={`${invoice.invoiceNumber} · ${invoice.patient.fullName} · net collected ${formatMoney(invoice.paidAmount, { exact: true })}`}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="danger" onClick={() => void submit()} loading={saving}>Issue refund</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="red" title="Refund not issued">{error}</Alert>}
        <Alert tone="amber">
          A refund reduces the net amount held against this invoice. If you are refunding because the service was cancelled, use <span className="font-semibold">Cancel invoice</span> instead so the invoice and refund are settled together.
        </Alert>
        <Field label="Refund amount (BDT)" htmlFor="refund-amount" required hint={`Cannot exceed the net collected amount of ${formatMoney(invoice.paidAmount, { exact: true })}.`}>
          <Input id="refund-amount" type="number" inputMode="decimal" min="0.01" max={invoice.paidAmount} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Refund method" htmlFor="refund-method" required>
          <Select id="refund-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
          </Select>
        </Field>
        <Field label="Reason for refund" htmlFor="refund-reason" required>
          <Textarea id="refund-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="e.g. Patient changed their mind before the consultation" />
        </Field>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Cancel invoice modal
// ---------------------------------------------------------------------------
function CancelInvoiceModal({ invoice, onClose, onUpdated }: { invoice: InvoiceDetail; onClose: () => void; onUpdated: (invoice: InvoiceDetail) => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [refundMethod, setRefundMethod] = useState<PaymentMethod | "">("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const paid = invoice.paidAmount;

  async function submit() {
    setError(null);
    if (reason.trim().length < 3) {
      setError("Please provide a cancellation reason (at least 3 characters).");
      return;
    }
    if (paid > 0 && !refundMethod) {
      setError(`This invoice holds ${formatMoney(paid, { exact: true })}. Choose how the refund should be paid out.`);
      return;
    }
    setSaving(true);
    try {
      const result = await apiFetch<{ invoice: InvoiceDetail }>(`/api/invoices/${invoice.id}/cancel`, {
        method: "POST",
        body: { reason: reason.trim(), refundMethod: refundMethod || undefined },
      });
      toast.success(paid > 0 ? `Invoice cancelled · ${formatMoney(paid, { exact: true })} refunded via ${PAYMENT_METHOD_LABELS[refundMethod as PaymentMethod]}.` : "Invoice cancelled.");
      onUpdated(result.invoice);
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
      title="Cancel this invoice?"
      description={`${invoice.invoiceNumber} · ${invoice.patient.fullName} · total ${formatMoney(invoice.total, { exact: true })}`}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Keep invoice</Button>
          <Button variant="danger" onClick={() => void submit()} loading={saving}>{paid > 0 ? "Cancel invoice & refund" : "Cancel invoice"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="red" title="Invoice not cancelled">{error}</Alert>}
        {paid > 0 ? (
          <Alert tone="amber" title={`${formatMoney(paid, { exact: true })} was collected on this invoice`}>
            Cancelling refunds the full net collected amount atomically and records both the refund and the cancellation in the audit trail.
          </Alert>
        ) : (
          <p className="text-sm text-slate-600">Nothing has been paid on this invoice, so it can be cancelled without a refund. Any uncollected lab order attached to it is cancelled as well.</p>
        )}
        <Field label="Cancellation reason" htmlFor="cancel-invoice-reason" required>
          <Textarea id="cancel-invoice-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="e.g. Duplicate invoice / service not required" />
        </Field>
        {paid > 0 && (
          <Field label="Refund method" htmlFor="cancel-refund-method" required hint={`${formatMoney(paid, { exact: true })} will be refunded using this method.`}>
            <Select id="cancel-refund-method" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as PaymentMethod | "")}>
              <option value="">Select refund method</option>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}
