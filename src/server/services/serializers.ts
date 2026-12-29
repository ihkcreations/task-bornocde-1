import type { InvoiceStatus } from "@/lib/constants";

export function toNum(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "object" && "toNumber" in (value as object)) {
    return Number((value as { toNumber: () => number }).toNumber());
  }
  return Number(value);
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function serializeInvoiceSummary(inv: {
  id: string;
  invoiceNumber: string;
  status: InvoiceStatus | string;
  total: unknown;
  paidAmount: unknown;
}) {
  const total = toNum(inv.total);
  const paid = toNum(inv.paidAmount);
  return {
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    status: inv.status,
    total,
    paidAmount: paid,
    balanceDue: round2(Math.max(0, total - paid)),
  };
}
