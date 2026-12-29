"use client";

import Link from "next/link";
import useSWR from "swr";
import { ArrowRight, ReceiptText, Wallet } from "lucide-react";
import { Alert, EmptyState, InvoiceStatusBadge, LoadingBlock, PageHeader, StatCard, buttonStyles, cn } from "@/components/ui";
import { errorMessage } from "@/lib/client";
import { formatDate, formatMoney } from "@/lib/format";
import type { InvoiceListResponse } from "@/lib/types";

export function PortalInvoices() {
  const { data, error, isLoading, mutate } = useSWR<InvoiceListResponse>("/api/invoices?limit=50");

  return (
    <div>
      <PageHeader
        title="My bills & receipts"
        description="Every consultation and lab order has an invoice. Open one to see its items, payments and refunds — or print a copy for your records."
      />

      {error && !data && <Alert tone="red" title="Could not load your invoices">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button></Alert>}

      {isLoading && !data ? (
        <LoadingBlock label="Loading your invoices…" />
      ) : data ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <StatCard label="Total billed" value={formatMoney(data.summary.billed)} hint={`${data.summary.invoiceCount} invoice${data.summary.invoiceCount === 1 ? "" : "s"}`} icon={ReceiptText} tone="brand" />
            <StatCard label="Paid so far" value={formatMoney(data.summary.collected)} hint={data.summary.refunded > 0 ? `Refunds received: ${formatMoney(data.summary.refunded)}` : "Payments recorded at reception"} icon={Wallet} tone="green" />
            <StatCard label="Outstanding" value={formatMoney(data.summary.outstanding)} hint={data.summary.outstanding > 0 ? "Payable at the reception desk" : "Nothing due — all settled"} icon={Wallet} tone={data.summary.outstanding > 0 ? "amber" : "green"} />
          </div>

          {data.items.length === 0 ? (
            <div className="card">
              <EmptyState icon={ReceiptText} title="No invoices yet" description="Invoices are created automatically when you book a consultation or a lab test is ordered." />
            </div>
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left">
                  <thead className="bg-slate-50/70">
                    <tr>
                      <th className="th">Invoice</th>
                      <th className="th">Date</th>
                      <th className="th">For</th>
                      <th className="th text-right">Total</th>
                      <th className="th text-right">Paid</th>
                      <th className="th text-right">Due</th>
                      <th className="th">Status</th>
                      <th className="th text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.items.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50/60">
                        <td className="td"><Link href={`/portal/invoices/${inv.id}`} className="font-medium text-brand-700 hover:underline">{inv.invoiceNumber}</Link></td>
                        <td className="td whitespace-nowrap text-xs text-slate-600">{formatDate(inv.createdAt.slice(0, 10))}</td>
                        <td className="td">
                          <p className="text-sm text-slate-800">{inv.sourceLabel}{inv.appointment ? ` · Dr. ${inv.appointment.doctorName}` : inv.labOrder ? ` · ${inv.labOrder.orderNumber}` : ""}</p>
                          <p className="max-w-[16rem] truncate text-xs text-slate-500">{inv.description}</p>
                        </td>
                        <td className="td text-right font-medium text-slate-900">{formatMoney(inv.total)}</td>
                        <td className="td text-right text-slate-700">{formatMoney(inv.paidAmount)}</td>
                        <td className={cn("td text-right", inv.balanceDue > 0 && inv.status !== "CANCELLED" ? "font-semibold text-rose-600" : "text-slate-400")}>{inv.status === "CANCELLED" ? "—" : formatMoney(inv.balanceDue)}</td>
                        <td className="td"><InvoiceStatusBadge status={inv.status} /></td>
                        <td className="td text-right">
                          <Link href={`/portal/invoices/${inv.id}`} className={buttonStyles("outline", "sm")}>View <ArrowRight className="h-3.5 w-3.5" /></Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <p className="mt-4 text-xs text-slate-400">Payments are collected at the reception desk (cash, card or mobile banking). This portal shows the same ledger reception uses — no separate statement to request.</p>
        </>
      ) : null}
    </div>
  );
}
