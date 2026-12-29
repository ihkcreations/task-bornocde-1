import { describe, expect, it } from "vitest";
import {
  applyDiscount,
  applyPayment,
  applyRefund,
  computeBalanceDue,
  computeInvoiceStatus,
  invoiceBalance,
  round2,
  validateDiscount,
  validatePaymentAmount,
  validateRefundAmount,
  type InvoiceAmounts,
} from "@/server/domain/billing";

const base = (): InvoiceAmounts => ({ subtotal: 1000, discountAmount: 0, total: 1000, paidAmount: 0, refundedAmount: 0 });

describe("invoice status & balance", () => {
  it("derives status from totals", () => {
    expect(computeInvoiceStatus({ total: 1000, paidAmount: 0, cancelled: false })).toBe("UNPAID");
    expect(computeInvoiceStatus({ total: 1000, paidAmount: 400, cancelled: false })).toBe("PARTIALLY_PAID");
    expect(computeInvoiceStatus({ total: 1000, paidAmount: 1000, cancelled: false })).toBe("PAID");
    expect(computeInvoiceStatus({ total: 1000, paidAmount: 1000, cancelled: true })).toBe("CANCELLED");
  });

  it("treats a fully discounted (zero-total) invoice as paid", () => {
    expect(computeInvoiceStatus({ total: 0, paidAmount: 0, cancelled: false })).toBe("PAID");
  });

  it("never returns a negative balance due", () => {
    expect(computeBalanceDue(1000, 1200)).toBe(0);
    expect(computeBalanceDue(1000, 250.5)).toBe(749.5);
    expect(invoiceBalance({ total: 500, paidAmount: 125 })).toBe(375);
  });

  it("rounds to two decimal places without float drift", () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(1000.005)).toBe(1000.01);
  });
});

describe("payments", () => {
  it("rejects zero, negative and overpayments", () => {
    expect(validatePaymentAmount(0, 500)).toMatch(/greater than zero/i);
    expect(validatePaymentAmount(-10, 500)).toMatch(/greater than zero/i);
    expect(validatePaymentAmount(600, 500)).toMatch(/outstanding balance/i);
  });

  it("accepts exact and partial payments", () => {
    expect(validatePaymentAmount(500, 500)).toBeNull();
    expect(validatePaymentAmount(0.5, 500)).toBeNull();
  });

  it("applies partial payments and settles when the balance is cleared", () => {
    const first = applyPayment(base(), 300);
    expect(first.paidAmount).toBe(300);
    expect(computeInvoiceStatus({ ...first, cancelled: false })).toBe("PARTIALLY_PAID");

    const second = applyPayment(first, 700);
    expect(second.paidAmount).toBe(1000);
    expect(computeInvoiceStatus({ ...second, cancelled: false })).toBe("PAID");
  });

  it("handles paisa-level amounts precisely", () => {
    const inv = applyPayment(base(), 333.33);
    const inv2 = applyPayment(inv, 333.33);
    const inv3 = applyPayment(inv2, 333.34);
    expect(inv3.paidAmount).toBe(1000);
    expect(computeInvoiceStatus({ ...inv3, cancelled: false })).toBe("PAID");
  });
});

describe("refunds", () => {
  it("cannot refund more than the net collected amount", () => {
    expect(validateRefundAmount(0, 500)).toMatch(/greater than zero/i);
    expect(validateRefundAmount(500.01, 500)).toMatch(/net collected/i);
    expect(validateRefundAmount(500, 500)).toBeNull();
  });

  it("reduces net paid, accumulates refunded total and recomputes status", () => {
    const paid = applyPayment(base(), 1000);
    const refunded = applyRefund(paid, 400);
    expect(refunded.paidAmount).toBe(600);
    expect(refunded.refundedAmount).toBe(400);
    expect(computeInvoiceStatus({ ...refunded, cancelled: false })).toBe("PARTIALLY_PAID");
    expect(invoiceBalance(refunded)).toBe(400);

    const fullyRefunded = applyRefund(paid, 1000);
    expect(fullyRefunded.paidAmount).toBe(0);
    expect(computeInvoiceStatus({ ...fullyRefunded, cancelled: false })).toBe("UNPAID");
  });
});

describe("discounts", () => {
  it("blocks discounts once a payment exists", () => {
    expect(validateDiscount(100, 1000, 200, "Staff")).toMatch(/before any payment/i);
  });

  it("validates ranges and requires a reason for a non-zero discount", () => {
    expect(validateDiscount(-1, 1000, 0, "x")).toMatch(/negative/i);
    expect(validateDiscount(1001, 1000, 0, "x")).toMatch(/cannot exceed the subtotal/i);
    expect(validateDiscount(100, 1000, 0, "")).toMatch(/reason is required/i);
    expect(validateDiscount(100, 1000, 0, null)).toMatch(/reason is required/i);
    expect(validateDiscount(0, 1000, 0, null)).toBeNull();
    expect(validateDiscount(100, 1000, 0, "Management approved")).toBeNull();
  });

  it("recomputes total and lets a full discount settle the invoice", () => {
    const discounted = applyDiscount(base(), 250);
    expect(discounted.total).toBe(750);
    expect(discounted.discountAmount).toBe(250);
    expect(computeInvoiceStatus({ ...discounted, cancelled: false })).toBe("UNPAID");

    const fullyDiscounted = applyDiscount(base(), 1000);
    expect(fullyDiscounted.total).toBe(0);
    expect(computeInvoiceStatus({ ...fullyDiscounted, cancelled: false })).toBe("PAID");
  });

  it("removing a discount restores the subtotal", () => {
    const discounted = applyDiscount(base(), 250);
    const restored = applyDiscount(discounted, 0);
    expect(restored.total).toBe(1000);
    expect(restored.discountAmount).toBe(0);
  });
});
