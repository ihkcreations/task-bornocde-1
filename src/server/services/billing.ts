import type { Prisma } from "@prisma/client";
import { prisma, runTransaction } from "../db";
import { AppError } from "../errors";
import { acquireLock } from "../locks";
import { nextReceiptNumber, nextRefundNumber } from "../numbering";
import { buildDiff, recordAudit } from "../audit";
import { assertBranchAccess, assertRole } from "../access";
import { notifyRole, notifyUsers } from "./notifications";
import { round2, serializeInvoiceSummary, toNum } from "./serializers";
import {
  applyDiscount,
  computeBalanceDue,
  computeInvoiceStatus,
  validateDiscount,
  validatePaymentAmount,
  validateRefundAmount,
} from "../domain/billing";
import { addDays, dhakaInstant, formatDate, formatMoney, isValidDateString, toDhakaDateString, todayDhaka } from "@/lib/format";
import {
  INVOICE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  type InvoiceStatus,
  type PaymentMethod,
} from "@/lib/constants";
import type { Actor } from "../types";
import type { z } from "zod";
import type { cancelInvoiceSchema, discountSchema, paymentSchema, refundSchema } from "@/lib/schemas";

type PaymentInput = z.infer<typeof paymentSchema>;
type RefundInput = z.infer<typeof refundSchema>;
type DiscountInput = z.infer<typeof discountSchema>;
type CancelInvoiceInput = z.infer<typeof cancelInvoiceSchema>;

// ---------------------------------------------------------------------------
// List & detail
// ---------------------------------------------------------------------------

const invoiceListInclude = {
  patient: { select: { id: true, mrn: true, fullName: true, phone: true } },
  branch: { select: { id: true, name: true, code: true } },
  appointment: { select: { id: true, appointmentDate: true, doctor: { select: { user: { select: { fullName: true } } } } } },
  labOrder: { select: { id: true, orderNumber: true, status: true } },
  items: { select: { description: true } },
  _count: { select: { payments: true, refunds: true } },
} satisfies Prisma.InvoiceInclude;

type InvoiceListRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceListInclude }>;

function serializeInvoiceRow(inv: InvoiceListRow) {
  const summary = serializeInvoiceSummary(inv);
  return {
    ...summary,
    subtotal: toNum(inv.subtotal),
    discountAmount: toNum(inv.discountAmount),
    refundedAmount: toNum(inv.refundedAmount),
    createdAt: inv.createdAt,
    patient: inv.patient,
    branch: inv.branch,
    appointment: inv.appointment
      ? {
          id: inv.appointment.id,
          appointmentDate: inv.appointment.appointmentDate,
          doctorName: inv.appointment.doctor.user.fullName,
        }
      : null,
    labOrder: inv.labOrder,
    sourceLabel: inv.appointment ? "Consultation" : inv.labOrder ? "Diagnostic" : "Other",
    description: inv.items.map((i) => i.description).join("; ") || "—",
    paymentsCount: inv._count.payments,
    refundsCount: inv._count.refunds,
  };
}

export interface InvoiceListParams {
  statuses?: InvoiceStatus[] | null;
  branchId?: string | null;
  q?: string | null;
  from?: string | null;
  to?: string | null;
  page?: number;
  limit?: number;
}

function invoiceDateFilter(from?: string | null, to?: string | null): Prisma.DateTimeFilter | undefined {
  const filter: Prisma.DateTimeFilter = {};
  if (from && isValidDateString(from)) filter.gte = dhakaInstant(from, "00:00");
  if (to && isValidDateString(to)) filter.lt = dhakaInstant(addDays(to, 1), "00:00");
  return filter.gte || filter.lt ? filter : undefined;
}

export async function listInvoices(actor: Actor, params: InvoiceListParams = {}) {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST", "PATIENT"]);
  const where: Prisma.InvoiceWhereInput = {};

  if (actor.role === "PATIENT") {
    if (!actor.patientId) throw AppError.forbidden("Your account is not linked to a patient record.");
    where.patientId = actor.patientId;
  } else if (actor.role === "ADMIN") {
    if (params.branchId) where.branchId = params.branchId;
  } else {
    where.branchId = actor.branchId ?? "__none__";
  }

  if (params.statuses && params.statuses.length > 0) where.status = { in: params.statuses };

  const createdAt = invoiceDateFilter(params.from, params.to);
  if (createdAt) where.createdAt = createdAt;

  const q = params.q?.trim();
  if (q) {
    where.OR = [
      { invoiceNumber: { contains: q, mode: "insensitive" } },
      { patient: { fullName: { contains: q, mode: "insensitive" } } },
      { patient: { phone: { contains: q } } },
      { patient: { mrn: { contains: q, mode: "insensitive" } } },
    ];
  }

  const rows = await prisma.invoice.findMany({
    where,
    include: invoiceListInclude,
    orderBy: { createdAt: "desc" },
    take: 1000,
  });
  const items = rows.map(serializeInvoiceRow);

  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(200, Math.max(1, params.limit ?? 25));

  const active = items.filter((i) => i.status !== "CANCELLED");
  const summary = {
    invoiceCount: items.length,
    billed: round2(active.reduce((s, i) => s + i.total, 0)),
    collected: round2(active.reduce((s, i) => s + i.paidAmount, 0)),
    outstanding: round2(active.reduce((s, i) => s + i.balanceDue, 0)),
    refunded: round2(items.reduce((s, i) => s + i.refundedAmount, 0)),
    discounts: round2(active.reduce((s, i) => s + i.discountAmount, 0)),
    statusCounts: {
      UNPAID: items.filter((i) => i.status === "UNPAID").length,
      PARTIALLY_PAID: items.filter((i) => i.status === "PARTIALLY_PAID").length,
      PAID: items.filter((i) => i.status === "PAID").length,
      CANCELLED: items.filter((i) => i.status === "CANCELLED").length,
    },
  };

  return {
    items: items.slice((page - 1) * limit, page * limit),
    total: items.length,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(items.length / limit)),
    summary,
  };
}

const invoiceDetailInclude = {
  patient: {
    select: {
      id: true,
      mrn: true,
      fullName: true,
      phone: true,
      email: true,
      gender: true,
      dateOfBirth: true,
      bloodGroup: true,
      address: true,
    },
  },
  branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
  appointment: {
    include: {
      doctor: { select: { specialization: true, user: { select: { fullName: true } } } },
    },
  },
  labOrder: {
    include: {
      items: { select: { id: true, testName: true, testCode: true } },
      doctor: { include: { user: { select: { fullName: true } } } },
    },
  },
  createdBy: { select: { fullName: true } },
  cancelledBy: { select: { fullName: true } },
  items: true,
  payments: { orderBy: { paidAt: "desc" }, include: { receivedBy: { select: { fullName: true } } } },
  refunds: { orderBy: { refundedAt: "desc" }, include: { refundedBy: { select: { fullName: true } } } },
} satisfies Prisma.InvoiceInclude;

type InvoiceDetailRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceDetailInclude }>;

function serializeInvoiceDetail(inv: InvoiceDetailRow) {
  return {
    ...serializeInvoiceSummary(inv),
    subtotal: toNum(inv.subtotal),
    discountAmount: toNum(inv.discountAmount),
    discountReason: inv.discountReason,
    refundedAmount: toNum(inv.refundedAmount),
    cancellationReason: inv.cancellationReason,
    cancelledAt: inv.cancelledAt,
    cancelledBy: inv.cancelledBy?.fullName ?? null,
    createdBy: inv.createdBy?.fullName ?? null,
    version: inv.version,
    createdAt: inv.createdAt,
    updatedAt: inv.updatedAt,
    patient: inv.patient,
    branch: inv.branch,
    appointment: inv.appointment
      ? {
          id: inv.appointment.id,
          appointmentDate: inv.appointment.appointmentDate,
          slotStart: inv.appointment.slotStart,
          tokenNumber: inv.appointment.tokenNumber,
          status: inv.appointment.status,
          doctorName: inv.appointment.doctor.user.fullName,
          specialization: inv.appointment.doctor.specialization,
        }
      : null,
    labOrder: inv.labOrder
      ? {
          id: inv.labOrder.id,
          orderNumber: inv.labOrder.orderNumber,
          status: inv.labOrder.status,
          doctorName: inv.labOrder.doctor?.user.fullName ?? null,
          tests: inv.labOrder.items.map((i) => i.testName),
        }
      : null,
    items: inv.items.map((i) => ({
      id: i.id,
      description: i.description,
      sourceType: i.sourceType,
      quantity: i.quantity,
      unitPrice: toNum(i.unitPrice),
      lineTotal: toNum(i.lineTotal),
    })),
    payments: inv.payments.map((p) => ({
      id: p.id,
      receiptNumber: p.receiptNumber,
      amount: toNum(p.amount),
      method: p.method,
      reference: p.reference,
      note: p.note,
      paidAt: p.paidAt,
      receivedBy: p.receivedBy.fullName,
    })),
    refunds: inv.refunds.map((r) => ({
      id: r.id,
      refundNumber: r.refundNumber,
      amount: toNum(r.amount),
      reason: r.reason,
      method: r.method,
      refundedAt: r.refundedAt,
      refundedBy: r.refundedBy.fullName,
    })),
  };
}

export type InvoiceDetail = ReturnType<typeof serializeInvoiceDetail>;

export async function getInvoice(actor: Actor, id: string): Promise<InvoiceDetail> {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST", "PATIENT"]);
  const invoice = await prisma.invoice.findUnique({ where: { id }, include: invoiceDetailInclude });
  if (!invoice) throw AppError.notFound("invoice");

  if (actor.role === "PATIENT") {
    if (actor.patientId !== invoice.patientId) throw AppError.notFound("invoice");
  } else {
    assertBranchAccess(actor, invoice.branchId);
  }
  return serializeInvoiceDetail(invoice);
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export async function recordPayment(actor: Actor, invoiceId: string, input: PaymentInput) {
  assertRole(actor.role, ["RECEPTIONIST", "ADMIN"]);

  await runTransaction(async (tx) => {
    await acquireLock(tx, `invoice:${invoiceId}`);
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        patient: { select: { fullName: true, userId: true, mrn: true } },
        labOrder: { select: { id: true, orderNumber: true, status: true } },
      },
    });
    if (!invoice) throw AppError.notFound("invoice");
    assertBranchAccess(actor, invoice.branchId);

    if (invoice.status === "CANCELLED") {
      throw AppError.conflict("Cancelled invoices cannot accept payments.", "INVOICE_CANCELLED");
    }

    const total = toNum(invoice.total);
    const paid = toNum(invoice.paidAmount);
    const balance = computeBalanceDue(total, paid);
    const error = validatePaymentAmount(input.amount, balance);
    if (error) throw AppError.unprocessable(error, "INVALID_PAYMENT", { balanceDue: balance });

    const amount = round2(input.amount);
    const nextPaid = round2(paid + amount);
    const nextStatus = computeInvoiceStatus({ total, paidAmount: nextPaid, cancelled: false });
    const today = todayDhaka();
    const receiptNumber = await nextReceiptNumber(tx, today);

    await tx.payment.create({
      data: {
        receiptNumber,
        invoiceId,
        amount,
        method: input.method,
        reference: input.reference,
        note: input.note,
        receivedById: actor.id,
      },
    });

    const updated = await tx.invoice.updateMany({
      where: { id: invoiceId, version: invoice.version },
      data: { paidAmount: nextPaid, status: nextStatus, version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw AppError.conflict("This invoice was updated at the same moment. Please try again.", "CONCURRENT_UPDATE");
    }

    const balanceAfter = computeBalanceDue(total, nextPaid);
    await notifyUsers(tx, [invoice.patient.userId], {
      type: "PAYMENT_RECEIVED",
      title: "Payment received",
      body: `We received ${formatMoney(amount, { exact: true })} (${PAYMENT_METHOD_LABELS[input.method as PaymentMethod]}) for invoice ${invoice.invoiceNumber}. ${balanceAfter > 0 ? `Remaining balance: ${formatMoney(balanceAfter, { exact: true })}.` : "The invoice is now fully paid."}`,
      link: "/portal/invoices",
    });

    if (invoice.labOrder && nextStatus === "PAID" && invoice.labOrder.status === "ORDERED") {
      await notifyRole(tx, "LAB_TECHNICIAN", invoice.branchId, {
        type: "LAB_UPDATE",
        title: "Sample collection ready",
        body: `Invoice ${invoice.invoiceNumber} for order ${invoice.labOrder.orderNumber} (${invoice.patient.fullName}) is fully paid. Sample collection can proceed.`,
        link: `/lab/${invoice.labOrder.id}`,
      });
    }

    await recordAudit(tx, {
      actor,
      entityType: "Invoice",
      entityId: invoiceId,
      action: "PAYMENT_RECORDED",
      summary: `Recorded payment ${formatMoney(amount, { exact: true })} via ${PAYMENT_METHOD_LABELS[input.method as PaymentMethod]} for ${invoice.invoiceNumber} (${receiptNumber}) — ${invoice.patient.fullName}`,
      branchId: invoice.branchId,
      diff: {
        paidAmount: { from: paid, to: nextPaid },
        status: { from: invoice.status, to: nextStatus },
      },
      ipAddress: actor.ip,
    });
  });

  return getInvoice(actor, invoiceId);
}

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

export async function recordRefund(actor: Actor, invoiceId: string, input: RefundInput) {
  assertRole(actor.role, ["RECEPTIONIST", "ADMIN"]);

  await runTransaction(async (tx) => {
    await acquireLock(tx, `invoice:${invoiceId}`);
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: { patient: { select: { fullName: true, userId: true } } },
    });
    if (!invoice) throw AppError.notFound("invoice");
    assertBranchAccess(actor, invoice.branchId);

    if (invoice.status === "CANCELLED") {
      throw AppError.conflict("This invoice is cancelled and its payments have already been settled.", "INVOICE_CANCELLED");
    }

    const total = toNum(invoice.total);
    const paid = toNum(invoice.paidAmount);
    const error = validateRefundAmount(input.amount, paid);
    if (error) throw AppError.unprocessable(error, "INVALID_REFUND", { paidAmount: paid });

    const amount = round2(input.amount);
    const nextPaid = round2(Math.max(0, paid - amount));
    const nextRefunded = round2(toNum(invoice.refundedAmount) + amount);
    const nextStatus = computeInvoiceStatus({ total, paidAmount: nextPaid, cancelled: false });
    const today = todayDhaka();
    const refundNumber = await nextRefundNumber(tx, today);

    await tx.refund.create({
      data: {
        refundNumber,
        invoiceId,
        amount,
        reason: input.reason,
        method: input.method,
        refundedById: actor.id,
      },
    });

    const updated = await tx.invoice.updateMany({
      where: { id: invoiceId, version: invoice.version },
      data: { paidAmount: nextPaid, refundedAmount: nextRefunded, status: nextStatus, version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw AppError.conflict("This invoice was updated at the same moment. Please try again.", "CONCURRENT_UPDATE");
    }

    await notifyUsers(tx, [invoice.patient.userId], {
      type: "PAYMENT_RECEIVED",
      title: "Refund issued",
      body: `A refund of ${formatMoney(amount, { exact: true })} (${PAYMENT_METHOD_LABELS[input.method as PaymentMethod]}) was issued for invoice ${invoice.invoiceNumber} (${refundNumber}). Reason: ${input.reason}`,
      link: "/portal/invoices",
    });

    await recordAudit(tx, {
      actor,
      entityType: "Invoice",
      entityId: invoiceId,
      action: "REFUND_ISSUED",
      summary: `Refunded ${formatMoney(amount, { exact: true })} via ${PAYMENT_METHOD_LABELS[input.method as PaymentMethod]} for ${invoice.invoiceNumber} (${refundNumber}): ${input.reason}`,
      branchId: invoice.branchId,
      reason: input.reason,
      diff: {
        paidAmount: { from: paid, to: nextPaid },
        refundedAmount: { from: toNum(invoice.refundedAmount), to: nextRefunded },
        status: { from: invoice.status, to: nextStatus },
      },
      ipAddress: actor.ip,
    });
  });

  return getInvoice(actor, invoiceId);
}

// ---------------------------------------------------------------------------
// Discounts
// ---------------------------------------------------------------------------

export async function applyDiscountToInvoice(actor: Actor, invoiceId: string, input: DiscountInput) {
  assertRole(actor.role, ["RECEPTIONIST", "ADMIN"]);

  await runTransaction(async (tx) => {
    await acquireLock(tx, `invoice:${invoiceId}`);
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: { patient: { select: { fullName: true, userId: true } } },
    });
    if (!invoice) throw AppError.notFound("invoice");
    assertBranchAccess(actor, invoice.branchId);

    if (invoice.status === "CANCELLED") {
      throw AppError.conflict("Cancelled invoices cannot be changed.", "INVOICE_CANCELLED");
    }

    const subtotal = toNum(invoice.subtotal);
    const paid = toNum(invoice.paidAmount);
    const error = validateDiscount(input.discountAmount, subtotal, paid, input.reason);
    if (error) throw AppError.unprocessable(error, "INVALID_DISCOUNT");

    const before = {
      subtotal,
      discountAmount: toNum(invoice.discountAmount),
      total: toNum(invoice.total),
      paidAmount: paid,
    };
    const after = applyDiscount({ ...before, refundedAmount: toNum(invoice.refundedAmount) }, input.discountAmount);
    const nextReason = after.discountAmount > 0 ? input.reason : null;
    const nextStatus = computeInvoiceStatus({ total: after.total, paidAmount: paid, cancelled: false });

    const updated = await tx.invoice.updateMany({
      where: { id: invoiceId, version: invoice.version },
      data: {
        discountAmount: after.discountAmount,
        discountReason: nextReason,
        total: after.total,
        status: nextStatus,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw AppError.conflict("This invoice was updated at the same moment. Please try again.", "CONCURRENT_UPDATE");
    }

    const diff = buildDiff<Record<string, unknown>>(
      { discountAmount: before.discountAmount, total: before.total, status: invoice.status },
      { discountAmount: after.discountAmount, total: after.total, status: nextStatus },
    );

    await notifyUsers(tx, [invoice.patient.userId], {
      type: "PAYMENT_RECEIVED",
      title: "Invoice updated",
      body:
        after.discountAmount > 0
          ? `A discount of ${formatMoney(after.discountAmount, { exact: true })} was applied to invoice ${invoice.invoiceNumber}. New total: ${formatMoney(after.total, { exact: true })}.`
          : `The discount on invoice ${invoice.invoiceNumber} was removed. Total: ${formatMoney(after.total, { exact: true })}.`,
      link: "/portal/invoices",
    });

    await recordAudit(tx, {
      actor,
      entityType: "Invoice",
      entityId: invoiceId,
      action: "DISCOUNT_APPLIED",
      summary:
        after.discountAmount > 0
          ? `Applied discount ${formatMoney(after.discountAmount, { exact: true })} to ${invoice.invoiceNumber} (${invoice.patient.fullName}): ${input.reason}. Total ${formatMoney(before.total, { exact: true })} → ${formatMoney(after.total, { exact: true })}`
          : `Removed discount from ${invoice.invoiceNumber}. Total ${formatMoney(before.total, { exact: true })} → ${formatMoney(after.total, { exact: true })}`,
      branchId: invoice.branchId,
      reason: input.reason,
      diff,
      ipAddress: actor.ip,
    });
  });

  return getInvoice(actor, invoiceId);
}

// ---------------------------------------------------------------------------
// Cancellation (with mandatory full refund of collected money)
// ---------------------------------------------------------------------------

export async function cancelInvoice(actor: Actor, invoiceId: string, input: CancelInvoiceInput) {
  assertRole(actor.role, ["RECEPTIONIST", "ADMIN"]);

  await runTransaction(async (tx) => {
    await acquireLock(tx, `invoice:${invoiceId}`);
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        patient: { select: { fullName: true, userId: true } },
        labOrder: { select: { id: true, orderNumber: true, status: true } },
      },
    });
    if (!invoice) throw AppError.notFound("invoice");
    assertBranchAccess(actor, invoice.branchId);

    if (invoice.status === "CANCELLED") {
      throw AppError.conflict("This invoice is already cancelled.", "ALREADY_CANCELLED");
    }

    const now = new Date();
    const today = todayDhaka();
    const paid = toNum(invoice.paidAmount);
    const refunded = toNum(invoice.refundedAmount);
    let refundNumber: string | null = null;
    let refundedNow = 0;

    if (paid > 0) {
      if (!input.refundMethod) {
        throw AppError.unprocessable(
          `This invoice has ${formatMoney(paid, { exact: true })} in collected payments. Choose a refund method so the amount is refunded as part of the cancellation.`,
          "REFUND_METHOD_REQUIRED",
          { paidAmount: paid },
        );
      }
      refundedNow = paid;
      refundNumber = await nextRefundNumber(tx, today);
      await tx.refund.create({
        data: {
          refundNumber,
          invoiceId,
          amount: paid,
          reason: `Invoice cancelled: ${input.reason}`,
          method: input.refundMethod,
          refundedById: actor.id,
        },
      });
    }

    const updated = await tx.invoice.updateMany({
      where: { id: invoiceId, version: invoice.version },
      data: {
        status: "CANCELLED",
        paidAmount: 0,
        refundedAmount: round2(refunded + refundedNow),
        cancellationReason: input.reason,
        cancelledAt: now,
        cancelledById: actor.id,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw AppError.conflict("This invoice was updated at the same moment. Please try again.", "CONCURRENT_UPDATE");
    }

    // If an uncollected lab order is attached, cancel it too so the lab queue stays clean.
    let labOrderCancelled = false;
    if (invoice.labOrder && invoice.labOrder.status === "ORDERED") {
      const labUpdated = await tx.labOrder.updateMany({
        where: { id: invoice.labOrder.id, status: "ORDERED" },
        data: { status: "CANCELLED", version: { increment: 1 } },
      });
      if (labUpdated.count > 0) {
        labOrderCancelled = true;
        await recordAudit(tx, {
          actor,
          entityType: "LabOrder",
          entityId: invoice.labOrder.id,
          action: "CANCEL",
          summary: `Lab order ${invoice.labOrder.orderNumber} cancelled automatically because invoice ${invoice.invoiceNumber} was cancelled`,
          branchId: invoice.branchId,
          reason: input.reason,
          diff: { status: { from: "ORDERED", to: "CANCELLED" } },
          ipAddress: actor.ip,
        });
      }
    }

    await notifyUsers(tx, [invoice.patient.userId], {
      type: "PAYMENT_RECEIVED",
      title: "Invoice cancelled",
      body: `Invoice ${invoice.invoiceNumber} was cancelled.${refundedNow > 0 ? ` A refund of ${formatMoney(refundedNow, { exact: true })} was issued (${PAYMENT_METHOD_LABELS[input.refundMethod as PaymentMethod]}, ${refundNumber}).` : ""} Reason: ${input.reason}`,
      link: "/portal/invoices",
    });

    await recordAudit(tx, {
      actor,
      entityType: "Invoice",
      entityId: invoiceId,
      action: "CANCEL",
      summary: `Cancelled invoice ${invoice.invoiceNumber} (${invoice.patient.fullName})${refundedNow > 0 ? ` with refund ${formatMoney(refundedNow, { exact: true })} via ${PAYMENT_METHOD_LABELS[input.refundMethod as PaymentMethod]} (${refundNumber})` : " (nothing had been paid)"}: ${input.reason}`,
      branchId: invoice.branchId,
      reason: input.reason,
      diff: {
        status: { from: invoice.status, to: "CANCELLED" },
        paidAmount: { from: paid, to: 0 },
        ...(refundedNow > 0 ? { refundedAmount: { from: refunded, to: round2(refunded + refundedNow) } } : {}),
      },
      ipAddress: actor.ip,
    });

    return { labOrderCancelled };
  });

  return getInvoice(actor, invoiceId);
}

// ---------------------------------------------------------------------------
// Finance summary & CSV export
// ---------------------------------------------------------------------------

export async function getFinanceSummary(
  actor: Actor,
  params: { branchId?: string | null; from?: string | null; to?: string | null } = {},
) {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST"]);
  const today = todayDhaka();
  const to = params.to && isValidDateString(params.to) ? params.to : today;
  const from = params.from && isValidDateString(params.from) ? params.from : addDays(to, -29);
  if (from > to) throw AppError.unprocessable("The start date must be on or before the end date.", "INVALID_RANGE");
  const days = Math.round((dhakaInstant(to, "00:00").getTime() - dhakaInstant(from, "00:00").getTime()) / 86_400_000) + 1;
  if (days > 366) throw AppError.unprocessable("Date ranges are limited to 366 days.", "RANGE_TOO_LARGE");

  const branchId = actor.role === "ADMIN" ? params.branchId || undefined : actor.branchId ?? "__none__";
  const fromInstant = dhakaInstant(from, "00:00");
  const toExclusive = dhakaInstant(addDays(to, 1), "00:00");

  const [invoices, payments, refunds] = await Promise.all([
    prisma.invoice.findMany({
      where: { ...(branchId ? { branchId } : {}), createdAt: { gte: fromInstant, lt: toExclusive } },
      select: { id: true, status: true, subtotal: true, discountAmount: true, total: true, paidAmount: true, createdAt: true },
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: fromInstant, lt: toExclusive }, ...(branchId ? { invoice: { branchId } } : {}) },
      select: { amount: true, method: true, paidAt: true },
    }),
    prisma.refund.findMany({
      where: { refundedAt: { gte: fromInstant, lt: toExclusive }, ...(branchId ? { invoice: { branchId } } : {}) },
      select: { amount: true, method: true, refundedAt: true },
    }),
  ]);

  const dailyMap = new Map<string, { date: string; billed: number; collected: number; refunds: number; invoices: number }>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    dailyMap.set(d, { date: d, billed: 0, collected: 0, refunds: 0, invoices: 0 });
  }

  const activeInvoices = invoices.filter((i) => i.status !== "CANCELLED");
  let billed = 0;
  let discounts = 0;
  let outstanding = 0;
  for (const inv of activeInvoices) {
    const total = toNum(inv.total);
    billed += total;
    discounts += toNum(inv.discountAmount);
    outstanding += Math.max(0, total - toNum(inv.paidAmount));
    const bucket = dailyMap.get(toDhakaDateString(inv.createdAt));
    if (bucket) {
      bucket.billed += total;
      bucket.invoices += 1;
    }
  }

  const methodMap = new Map<PaymentMethod, { method: PaymentMethod; collected: number; refunded: number; count: number }>();
  for (const method of Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]) {
    methodMap.set(method, { method, collected: 0, refunded: 0, count: 0 });
  }

  let collected = 0;
  for (const p of payments) {
    const amount = toNum(p.amount);
    collected += amount;
    const bucket = dailyMap.get(toDhakaDateString(p.paidAt));
    if (bucket) bucket.collected += amount;
    const m = methodMap.get(p.method as PaymentMethod);
    if (m) {
      m.collected += amount;
      m.count += 1;
    }
  }

  let refunded = 0;
  for (const r of refunds) {
    const amount = toNum(r.amount);
    refunded += amount;
    const bucket = dailyMap.get(toDhakaDateString(r.refundedAt));
    if (bucket) bucket.refunds += amount;
    const m = methodMap.get(r.method as PaymentMethod);
    if (m) m.refunded += amount;
  }

  const daily = [...dailyMap.values()].map((d) => ({
    date: d.date,
    billed: round2(d.billed),
    collected: round2(d.collected),
    refunds: round2(d.refunds),
    net: round2(d.collected - d.refunds),
    invoices: d.invoices,
  }));

  return {
    range: { from, to, days },
    totals: {
      invoiceCount: activeInvoices.length,
      cancelledCount: invoices.length - activeInvoices.length,
      billed: round2(billed),
      discounts: round2(discounts),
      collected: round2(collected),
      refunded: round2(refunded),
      netCollected: round2(collected - refunded),
      outstanding: round2(outstanding),
      paymentsCount: payments.length,
      refundsCount: refunds.length,
      averageInvoice: activeInvoices.length > 0 ? round2(billed / activeInvoices.length) : 0,
    },
    byMethod: [...methodMap.values()].map((m) => ({
      method: m.method,
      label: PAYMENT_METHOD_LABELS[m.method],
      collected: round2(m.collected),
      refunded: round2(m.refunded),
      net: round2(m.collected - m.refunded),
      count: m.count,
    })),
    daily,
  };
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function exportInvoicesCsv(actor: Actor, params: InvoiceListParams = {}): Promise<string> {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST"]);
  const where: Prisma.InvoiceWhereInput = {};
  if (actor.role === "ADMIN") {
    if (params.branchId) where.branchId = params.branchId;
  } else {
    where.branchId = actor.branchId ?? "__none__";
  }
  if (params.statuses && params.statuses.length > 0) where.status = { in: params.statuses };
  const createdAt = invoiceDateFilter(params.from, params.to);
  if (createdAt) where.createdAt = createdAt;
  const q = params.q?.trim();
  if (q) {
    where.OR = [
      { invoiceNumber: { contains: q, mode: "insensitive" } },
      { patient: { fullName: { contains: q, mode: "insensitive" } } },
      { patient: { phone: { contains: q } } },
      { patient: { mrn: { contains: q, mode: "insensitive" } } },
    ];
  }

  const rows = await prisma.invoice.findMany({ where, include: invoiceListInclude, orderBy: { createdAt: "desc" }, take: 5000 });
  const header = [
    "Invoice Number",
    "Created (Dhaka)",
    "Patient",
    "MRN",
    "Phone",
    "Branch",
    "Source",
    "Description",
    "Subtotal (BDT)",
    "Discount (BDT)",
    "Total (BDT)",
    "Paid (BDT)",
    "Balance Due (BDT)",
    "Refunded (BDT)",
    "Status",
  ];
  const lines = rows.map((inv) => {
    const s = serializeInvoiceSummary(inv);
    return [
      inv.invoiceNumber,
      `${formatDate(toDhakaDateString(inv.createdAt))} ${new Date(inv.createdAt).toISOString()}`,
      inv.patient.fullName,
      inv.patient.mrn,
      inv.patient.phone,
      inv.branch.name,
      inv.appointment ? "Consultation" : inv.labOrder ? "Diagnostic" : "Other",
      inv.items.map((i) => i.description).join("; "),
      toNum(inv.subtotal).toFixed(2),
      toNum(inv.discountAmount).toFixed(2),
      s.total.toFixed(2),
      s.paidAmount.toFixed(2),
      s.balanceDue.toFixed(2),
      toNum(inv.refundedAmount).toFixed(2),
      INVOICE_STATUS_LABELS[inv.status as InvoiceStatus],
    ]
      .map(csvCell)
      .join(",");
  });
  return [header.join(","), ...lines].join("\r\n");
}
