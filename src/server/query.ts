import type { NextRequest } from "next/server";
import { AppError } from "./errors";
import { isValidDateString } from "@/lib/format";
import { INVOICE_STATUSES, type InvoiceStatus } from "@/lib/constants";

/** Parses a comma-separated query parameter into a list of allowed enum values. */
export function parseEnumList<T extends string>(value: string | null, allowed: readonly T[]): T[] | null {
  if (!value) return null;
  const list = value
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s): s is T => (allowed as readonly string[]).includes(s));
  return list.length > 0 ? list : null;
}

export function parseOptionalDateParam(value: string | null, label: string): string | null {
  if (!value) return null;
  if (!isValidDateString(value)) throw AppError.unprocessable(`Enter a valid ${label} (YYYY-MM-DD).`, "INVALID_DATE");
  return value;
}

export interface InvoiceFilters {
  statuses: InvoiceStatus[] | null;
  branchId: string | null;
  q: string | null;
  from: string | null;
  to: string | null;
}

export function parseInvoiceFilters(req: NextRequest): InvoiceFilters {
  const sp = req.nextUrl.searchParams;
  return {
    statuses: parseEnumList(sp.get("status"), INVOICE_STATUSES),
    branchId: sp.get("branchId") || null,
    q: sp.get("q") || null,
    from: parseOptionalDateParam(sp.get("from"), "start date"),
    to: parseOptionalDateParam(sp.get("to"), "end date"),
  };
}
