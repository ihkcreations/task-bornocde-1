// Pure billing arithmetic. All amounts are rounded to 2 decimal places (poisha).
//
// Accounting model
// - total          = subtotal - discountAmount
// - paidAmount     = net amount currently held (payments added, refunds subtracted)
// - refundedAmount = cumulative refunds ever issued (informational)
// - balanceDue     = max(0, total - paidAmount)
// - status         = CANCELLED > PAID > PARTIALLY_PAID > UNPAID

import type { InvoiceStatus } from "@/lib/constants";
import { formatMoney } from "@/lib/format";

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeBalanceDue(total: number, paidAmount: number): number {
  return round2(Math.max(0, round2(total) - round2(paidAmount)));
}

export function computeInvoiceStatus(input: { total: number; paidAmount: number; cancelled: boolean }): InvoiceStatus {
  if (input.cancelled) return "CANCELLED";
  const total = round2(input.total);
  const paid = round2(input.paidAmount);
  if (paid >= total) return "PAID"; // also covers a fully discounted (zero-total) invoice
  if (paid > 0) return "PARTIALLY_PAID";
  return "UNPAID";
}

/** Returns a user-facing error message or null when the payment is valid. */
export function validatePaymentAmount(amount: number, balanceDue: number): string | null {
  const rounded = round2(amount);
  if (!(rounded > 0)) return "Payment amount must be greater than zero.";
  if (rounded > round2(balanceDue)) {
    return `Payment cannot exceed the outstanding balance of ${formatMoney(balanceDue, { exact: true })}.`;
  }
  return null;
}

/** Returns a user-facing error message or null when the refund is valid. */
export function validateRefundAmount(amount: number, paidAmount: number): string | null {
  const rounded = round2(amount);
  if (!(rounded > 0)) return "Refund amount must be greater than zero.";
  if (rounded > round2(paidAmount)) {
    return `Refund cannot exceed the net collected amount of ${formatMoney(paidAmount, { exact: true })}.`;
  }
  return null;
}

/** Returns a user-facing error message or null when the discount can be applied. */
export function validateDiscount(
  discountAmount: number,
  subtotal: number,
  paidAmount: number,
  reason: string | null | undefined,
): string | null {
  if (round2(paidAmount) > 0) {
    return "Discounts can only be adjusted before any payment has been recorded.";
  }
  const discount = round2(discountAmount);
  if (discount < 0) return "Discount cannot be negative.";
  if (discount > round2(subtotal)) {
    return `Discount cannot exceed the subtotal of ${formatMoney(subtotal, { exact: true })}.`;
  }
  if (discount > 0 && !(reason && reason.trim().length > 0)) {
    return "A reason is required when applying a discount.";
  }
  return null;
}

export interface InvoiceAmounts {
  subtotal: number;
  discountAmount: number;
  total: number;
  paidAmount: number;
  refundedAmount: number;
}

export function applyPayment(invoice: InvoiceAmounts, amount: number): InvoiceAmounts {
  const paidAmount = round2(invoice.paidAmount + round2(amount));
  return { ...invoice, paidAmount };
}

export function applyRefund(invoice: InvoiceAmounts, amount: number): InvoiceAmounts {
  const refund = round2(amount);
  return {
    ...invoice,
    paidAmount: round2(Math.max(0, invoice.paidAmount - refund)),
    refundedAmount: round2(invoice.refundedAmount + refund),
  };
}

export function applyDiscount(invoice: InvoiceAmounts, discountAmount: number): InvoiceAmounts {
  const discount = round2(discountAmount);
  return {
    ...invoice,
    discountAmount: discount,
    total: round2(Math.max(0, invoice.subtotal - discount)),
  };
}

export function statusOf(invoice: InvoiceAmounts, cancelled = false): InvoiceStatus {
  return computeInvoiceStatus({ total: invoice.total, paidAmount: invoice.paidAmount, cancelled });
}

export function invoiceBalance(invoice: Pick<InvoiceAmounts, "total" | "paidAmount">): number {
  return computeBalanceDue(invoice.total, invoice.paidAmount);
}
