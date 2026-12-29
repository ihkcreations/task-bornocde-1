import { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { acquireLock } from "./locks";

function compactDate(dateStr: string): string {
  return dateStr.replace(/-/g, "");
}

interface DailyNumberOptions {
  prefix: string;
  table: "Invoice" | "LabOrder" | "Payment" | "Refund" | "Patient";
  column: "invoiceNumber" | "orderNumber" | "reportCode" | "sampleBarcode" | "receiptNumber" | "refundNumber" | "mrn";
  datePart: string;
}

/**
 * Generates the next sequential document number like `INV-20261229-0001`.
 * Must be called inside a transaction; serialised per prefix + day via an
 * advisory lock so two concurrent requests never receive the same number.
 */
async function nextDailyNumber(tx: Tx, opts: DailyNumberOptions): Promise<string> {
  const { prefix, table, column, datePart } = opts;
  await acquireLock(tx, `docnum:${prefix}:${datePart}`);
  const like = `${prefix}-${datePart}-%`;
  const rows = await tx.$queryRaw<{ max: number | null }[]>(Prisma.sql`
    SELECT MAX(SUBSTRING(${Prisma.raw(`"${column}"`)} FROM '([0-9]+)$')::int) AS max
    FROM ${Prisma.raw(`"${table}"`)}
    WHERE ${Prisma.raw(`"${column}"`)} LIKE ${like}
  `);
  const next = (rows[0]?.max ?? 0) + 1;
  return `${prefix}-${datePart}-${String(next).padStart(4, "0")}`;
}

export function nextInvoiceNumber(tx: Tx, today: string): Promise<string> {
  return nextDailyNumber(tx, { prefix: "INV", table: "Invoice", column: "invoiceNumber", datePart: compactDate(today) });
}

export function nextLabOrderNumber(tx: Tx, today: string): Promise<string> {
  return nextDailyNumber(tx, { prefix: "LAB", table: "LabOrder", column: "orderNumber", datePart: compactDate(today) });
}

export function nextSampleBarcode(tx: Tx, today: string): Promise<string> {
  return nextDailyNumber(tx, { prefix: "SMP", table: "LabOrder", column: "sampleBarcode", datePart: compactDate(today) });
}

export function nextReportCode(tx: Tx, today: string): Promise<string> {
  return nextDailyNumber(tx, { prefix: "RPT", table: "LabOrder", column: "reportCode", datePart: compactDate(today) });
}

export function nextReceiptNumber(tx: Tx, today: string): Promise<string> {
  return nextDailyNumber(tx, { prefix: "RCP", table: "Payment", column: "receiptNumber", datePart: compactDate(today) });
}

export function nextRefundNumber(tx: Tx, today: string): Promise<string> {
  return nextDailyNumber(tx, { prefix: "RFD", table: "Refund", column: "refundNumber", datePart: compactDate(today) });
}

/** Medical record numbers are global and sequential: PT-000001, PT-000002 … */
export async function nextMrn(tx: Tx): Promise<string> {
  await acquireLock(tx, "docnum:MRN");
  const rows = await tx.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(SUBSTRING("mrn" FROM '([0-9]+)$')::int) AS max FROM "Patient" WHERE "mrn" LIKE 'PT-%'
  `;
  const next = (rows[0]?.max ?? 0) + 1;
  return `PT-${String(next).padStart(6, "0")}`;
}
