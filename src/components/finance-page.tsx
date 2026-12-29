"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronLeft, ChevronRight, CircleDollarSign, Download, FileText, HandCoins, ReceiptText, RefreshCw, Search, TrendingDown, Wallet } from "lucide-react";
import { useSession } from "@/components/session-context";
import { Alert, BarChart, Button, Card, CardHeader, EmptyState, Input, InvoiceStatusBadge, LoadingBlock, PageHeader, Select, StatCard, buttonStyles, cn } from "@/components/ui";
import { errorMessage, qs } from "@/lib/client";
import { INVOICE_STATUSES, INVOICE_STATUS_LABELS, type InvoiceStatus } from "@/lib/constants";
import { addDays, formatDate, formatDateCompact, formatMoney, formatMoneyCompact, todayDhaka } from "@/lib/format";
import type { BranchItem, FinanceSummary, InvoiceListResponse } from "@/lib/types";

export function FinancePage() {
  const user = useSession();
  const isAdmin = user.role === "ADMIN";
  const today = todayDhaka();

  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [branchId, setBranchId] = useState("");
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const filters = { from, to, branchId: isAdmin ? branchId : undefined };
  const summaryKey = `/api/finance/summary${qs(filters)}`;
  const listKey = `/api/invoices${qs({ ...filters, status: statusFilter === "ALL" ? undefined : statusFilter, q: debounced || undefined, page, limit: 10 })}`;
  const exportHref = `/api/invoices/export${qs({ ...filters, status: statusFilter === "ALL" ? undefined : statusFilter, q: debounced || undefined })}`;

  const { data: summary, error: summaryError, isLoading: summaryLoading, isValidating, mutate: mutateSummary } = useSWR<FinanceSummary>(summaryKey, { refreshInterval: 60000 });
  const { data: list, error: listError, isLoading: listLoading, mutate: mutateList } = useSWR<InvoiceListResponse>(listKey, { refreshInterval: 30000 });
  const { data: branchData } = useSWR<{ branches: BranchItem[] }>(isAdmin ? "/api/branches" : null);

  function setRange(days: number | "today") {
    if (days === "today") {
      setFrom(today);
      setTo(today);
    } else {
      setFrom(addDays(today, -(days - 1)));
      setTo(today);
    }
    setPage(1);
  }

  const rangeIs30 = from === addDays(today, -29) && to === today;
  const rangeIs7 = from === addDays(today, -6) && to === today;
  const rangeIsToday = from === today && to === today;

  const chartData = useMemo(() => (summary?.daily ?? []).map((d) => ({ label: formatDateCompact(d.date), value: d.net, hint: `${formatMoney(d.collected)} collected · ${formatMoney(d.refunds)} refunded` })), [summary]);
  const maxMethod = Math.max(1, ...(summary?.byMethod.map((m) => m.net) ?? [1]));

  return (
    <div>
      <PageHeader
        title="Billing & finance"
        description="Every consultation and lab order creates an invoice. Track collections, refunds, discounts and outstanding dues — figures reconcile with payments and refunds on the ledger."
        actions={
          <>
            <a href={exportHref} className={buttonStyles("outline", "md")}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
            <Button variant="outline" size="icon" onClick={() => { void mutateSummary(); void mutateList(); }} loading={isValidating} aria-label="Refresh finance data" title="Refresh">
              {!isValidating && <RefreshCw className="h-4 w-4" />}
            </Button>
          </>
        }
      />

      {/* Period & branch controls */}
      <Card className="mb-5 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Period</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Quick period">
              {[
                ["Today", "today"],
                ["7 days", 7],
                ["30 days", 30],
              ].map(([label, value]) => {
                const active = value === "today" ? rangeIsToday : value === 7 ? rangeIs7 : rangeIs30;
                return (
                  <button key={String(value)} type="button" onClick={() => setRange(value as number | "today")} className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition", active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}>
                    {label}
                  </button>
                );
              })}
            </div>
            <Input type="date" value={from} max={to} onChange={(e) => { if (e.target.value) { setFrom(e.target.value); setPage(1); } }} className="w-40" aria-label="From date" />
            <span className="text-sm text-slate-400">to</span>
            <Input type="date" value={to} min={from} onChange={(e) => { if (e.target.value) { setTo(e.target.value); setPage(1); } }} className="w-40" aria-label="To date" />
          </div>
          {isAdmin && (
            <Select value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1); }} className="w-52" aria-label="Filter by branch">
              <option value="">All branches</option>
              {(branchData?.branches ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          )}
        </div>
      </Card>

      {(summaryError && !summary) || (listError && !list) ? (
        <Alert tone="red" title="Could not load finance data">{errorMessage(summaryError ?? listError)}</Alert>
      ) : summaryLoading && !summary ? (
        <LoadingBlock label="Calculating finance summary…" />
      ) : summary ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard label="Billed in period" value={formatMoneyCompact(summary.totals.billed)} hint={`${summary.totals.invoiceCount} invoices raised (${summary.totals.cancelledCount} cancelled excluded) · ${formatMoney(summary.totals.discounts)} discounts`} icon={FileText} tone="brand" />
            <StatCard label="Collected in period" value={formatMoneyCompact(summary.totals.collected)} hint={`${summary.totals.paymentsCount} payments received · avg invoice ${formatMoney(summary.totals.averageInvoice)}`} icon={HandCoins} tone="green" />
            <StatCard label="Refunds issued" value={formatMoneyCompact(summary.totals.refunded)} hint={`${summary.totals.refundsCount} refund${summary.totals.refundsCount === 1 ? "" : "s"} in this period`} icon={TrendingDown} tone="red" />
            <StatCard label="Net collected" value={formatMoneyCompact(summary.totals.netCollected)} hint="Collected minus refunds — cash-basis revenue" icon={CircleDollarSign} tone="brand" />
            <StatCard label="Outstanding dues" value={formatMoneyCompact(summary.totals.outstanding)} hint="Unpaid balance on invoices raised in this period" icon={Wallet} tone="amber" />
            <StatCard label="Net by method" value={formatMoneyCompact(summary.byMethod.reduce((max, m) => (m.net > max.net ? m : max), summary.byMethod[0]).net)} hint={`Top channel: ${summary.byMethod.reduce((max, m) => (m.net > max.net ? m : max), summary.byMethod[0]).label}`} icon={ReceiptText} tone="violet" />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
            <Card>
              <CardHeader title="Daily net collections" subtitle={`Payments minus refunds per day · ${formatDate(summary.range.from)} → ${formatDate(summary.range.to)}`} />
              <div className="px-5 pb-5 pt-5">
                <BarChart data={chartData} formatValue={(n) => formatMoney(n)} height={170} labelEvery={Math.max(1, Math.ceil(chartData.length / 8))} />
                <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 text-sm">
                  <div><p className="text-xs text-slate-500">Billed</p><p className="font-semibold text-slate-900">{formatMoney(summary.totals.billed)}</p></div>
                  <div><p className="text-xs text-slate-500">Net collected</p><p className="font-semibold text-slate-900">{formatMoney(summary.totals.netCollected)}</p></div>
                  <div><p className="text-xs text-slate-500">Outstanding</p><p className="font-semibold text-slate-900">{formatMoney(summary.totals.outstanding)}</p></div>
                </div>
              </div>
            </Card>
            <Card>
              <CardHeader title="Payment channels" subtitle="Net collections by method in this period" />
              <ul className="space-y-4 px-5 py-5">
                {summary.byMethod.map((m) => (
                  <li key={m.method}>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium text-slate-800">{m.label} <span className="font-normal text-slate-400">· {m.count} payment{m.count === 1 ? "" : "s"}</span></span>
                      <span className="text-slate-900">{formatMoney(m.net)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.max(m.net > 0 ? 4 : 0, (Math.max(0, m.net) / maxMethod) * 100)}%` }} />
                    </div>
                    {m.refunded > 0 && <p className="mt-1 text-[11px] text-rose-600">Refunded {formatMoney(m.refunded)}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          {/* Invoices list */}
          <Card className="mt-6 overflow-hidden">
            <CardHeader
              title="Invoices"
              subtitle={list ? `${list.total} invoice${list.total === 1 ? "" : "s"} match the current filters` : "Loading…"}
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Invoice no., patient, MRN, phone…" className="h-9 w-60 pl-9 text-xs" aria-label="Search invoices" />
                  </div>
                </div>
              }
            />
            <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-5 py-3">
              {(["ALL", ...INVOICE_STATUSES] as (InvoiceStatus | "ALL")[]).map((status) => {
                const active = statusFilter === status;
                const count = status === "ALL" ? list?.summary.statusCounts : undefined;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => { setStatusFilter(status); setPage(1); }}
                    className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition", active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}
                  >
                    {status === "ALL" ? "All statuses" : INVOICE_STATUS_LABELS[status]}
                    {status === "ALL" && count && statusFilter === "ALL" && (
                      <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold", active ? "bg-white/20 text-white" : "bg-white text-slate-500")}>{Object.values(count).reduce((a, b) => a + b, 0)}</span>
                    )}
                  </button>
                );
              })}
            </div>

            {listLoading && !list ? (
              <LoadingBlock label="Loading invoices…" />
            ) : !list || list.items.length === 0 ? (
              <EmptyState icon={ReceiptText} title="No invoices match these filters" description="Try widening the period, clearing the search, or choosing another status." />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left">
                    <thead className="bg-slate-50/70">
                      <tr>
                        <th className="th">Invoice</th>
                        <th className="th">Date</th>
                        <th className="th">Patient</th>
                        {isAdmin && <th className="th">Branch</th>}
                        <th className="th text-right">Total</th>
                        <th className="th text-right">Paid</th>
                        <th className="th text-right">Balance</th>
                        <th className="th">Status</th>
                        <th className="th text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.items.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50/60">
                          <td className="td">
                            <Link href={`/invoices/${inv.id}`} className="font-medium text-brand-700 hover:underline">{inv.invoiceNumber}</Link>
                            <p className="max-w-[15rem] truncate text-xs text-slate-500" title={inv.description}>{inv.sourceLabel} · {inv.description}</p>
                          </td>
                          <td className="td whitespace-nowrap text-xs text-slate-600">{formatDate(inv.createdAt.slice(0, 10))}</td>
                          <td className="td">
                            <Link href={`/patients/${inv.patient.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">{inv.patient.fullName}</Link>
                            <p className="text-xs text-slate-500">{inv.patient.mrn} · {inv.patient.phone}</p>
                          </td>
                          {isAdmin && <td className="td text-xs text-slate-600">{inv.branch.name.replace("MediFlow ", "")}</td>}
                          <td className="td text-right font-medium text-slate-900">{formatMoney(inv.total)}</td>
                          <td className="td text-right text-slate-700">{formatMoney(inv.paidAmount)}</td>
                          <td className={cn("td text-right", inv.balanceDue > 0 && inv.status !== "CANCELLED" ? "font-semibold text-rose-600" : "text-slate-400")}>{inv.status === "CANCELLED" ? "—" : formatMoney(inv.balanceDue)}</td>
                          <td className="td"><InvoiceStatusBadge status={inv.status} /></td>
                          <td className="td text-right">
                            <Link href={`/invoices/${inv.id}`} className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50">Open</Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                  <span>Page {list.page} of {list.totalPages} · showing {list.items.length} of {list.total}</span>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft className="h-3.5 w-3.5" /> Previous</Button>
                    <Button variant="outline" size="sm" disabled={page >= list.totalPages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
              </>
            )}
          </Card>

          <p className="mt-4 text-xs leading-relaxed text-slate-400">
            How figures are calculated: <span className="font-medium text-slate-500">Billed</span> sums non-cancelled invoices created in the period · <span className="font-medium text-slate-500">Collected</span> sums payments received in the period (regardless of when the invoice was raised) · <span className="font-medium text-slate-500">Refunded</span> sums refunds issued in the period · <span className="font-medium text-slate-500">Outstanding</span> is the unpaid balance on invoices raised in the period.
          </p>
        </>
      ) : null}
    </div>
  );
}
