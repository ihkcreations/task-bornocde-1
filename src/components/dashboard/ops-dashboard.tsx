"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  Activity,
  ArrowRight,
  CalendarCheck2,
  CalendarClock,
  CircleDollarSign,
  Clock3,
  FlaskConical,
  ListOrdered,
  RefreshCw,
  Stethoscope,
  Users,
  Wallet,
} from "lucide-react";
import { useSession } from "@/components/session-context";
import { Alert, Badge, BarChart, Button, Card, CardHeader, EmptyState, PageHeader, Select, Skeleton, StatCard, cn } from "@/components/ui";
import { errorMessage, qs } from "@/lib/client";
import { formatDate, formatDateCompact, formatHours, formatMoney, formatMoneyCompact, formatTime, toDhakaParts } from "@/lib/format";
import type { BranchItem, DashboardData } from "@/lib/types";

type TrendMetric = "appointments" | "revenue" | "labOrders";

function greeting(): string {
  const hour = toDhakaParts(new Date()).hour;
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function OpsDashboard() {
  const user = useSession();
  const isAdmin = user.role === "ADMIN";
  const [branchId, setBranchId] = useState("");
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);
  const [metric, setMetric] = useState<TrendMetric>("appointments");

  const key = `/api/dashboard${qs({ branchId: isAdmin ? branchId : undefined, range: rangeDays })}`;
  const { data, error, isLoading, isValidating, mutate } = useSWR<DashboardData>(key, { refreshInterval: 30000 });
  const { data: branchData } = useSWR<{ branches: BranchItem[] }>(isAdmin ? "/api/branches" : null);

  if (error && !data) {
    return (
      <div>
        <PageHeader title="Operations dashboard" />
        <Alert tone="red" title="Could not load the dashboard">
          {errorMessage(error)}{" "}
          <button type="button" onClick={() => void mutate()} className="font-semibold underline">Try again</button>
        </Alert>
      </div>
    );
  }
  if (isLoading || !data) {
    return (
      <div>
        <PageHeader title="Operations dashboard" description="Loading today's clinic snapshot…" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
        </div>
        <Skeleton className="mt-6 h-72" />
      </div>
    );
  }

  const t = data.todayStats;
  const r = data.rangeStats;
  const lab = data.laboratory;

  const trendData = data.trend.map((d) => {
    if (metric === "appointments") return { label: formatDateCompact(d.date), value: d.appointments, hint: `${d.completed} completed` };
    if (metric === "revenue") return { label: formatDateCompact(d.date), value: d.revenue, hint: `${formatMoney(d.collected)} collected · ${formatMoney(d.refunds)} refunded` };
    return { label: formatDateCompact(d.date), value: d.labOrders, hint: "lab orders created" };
  });
  const trendFormat = metric === "revenue" ? (n: number) => formatMoney(n) : (n: number) => String(n);
  const trendTotal = data.trend.reduce((sum, d) => sum + (metric === "appointments" ? d.appointments : metric === "revenue" ? d.revenue : d.labOrders), 0);

  return (
    <div>
      <PageHeader
        eyebrow={formatDate(data.today, "long")}
        title={`${greeting()}, ${user.fullName.split(" ")[0]}`}
        description={isAdmin ? "Live view across every branch — operations, diagnostics and money." : "Live view of your branch — patients, queue, diagnostics and collections."}
        actions={
          <>
            {isAdmin && (
              <Select aria-label="Filter by branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-48">
                <option value="">All branches</option>
                {(branchData?.branches ?? data.branches).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            )}
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm" role="group" aria-label="Trend range">
              {([7, 30] as const).map((days) => (
                <button key={days} type="button" onClick={() => setRangeDays(days)} className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition", rangeDays === days ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}>
                  {days} days
                </button>
              ))}
            </div>
            <Button variant="outline" size="icon" onClick={() => void mutate()} loading={isValidating} aria-label="Refresh dashboard" title="Refresh">
              {!isValidating && <RefreshCw className="h-4 w-4" />}
            </Button>
          </>
        }
      />

      {/* Today at a glance */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Appointments today" value={t.active} hint={`${t.completed} completed · ${t.scheduled} upcoming · ${t.cancelled + t.noShow} cancelled/no-show`} icon={CalendarCheck2} tone="brand" />
        <StatCard label="Waiting right now" value={t.waitingNow} hint={t.inConsultation > 0 ? `${t.inConsultation} in consultation · avg wait ${t.avgWaitMinutes ?? "—"} min` : `Nobody in consultation · avg wait ${t.avgWaitMinutes ?? "—"} min`} icon={Users} tone="amber" />
        <StatCard label="Revenue today" value={formatMoney(t.revenueToday)} hint={`${formatMoney(t.collectedToday)} collected − ${formatMoney(t.refundedToday)} refunded`} icon={CircleDollarSign} tone="green" />
        <StatCard label="Outstanding dues" value={formatMoneyCompact(t.outstandingTotal)} hint="Across all unpaid & partial invoices" icon={Wallet} tone="red" />
        <StatCard label="Needs rescheduling" value={t.needsReschedule} hint="Affected by schedule changes today" icon={CalendarClock} tone="orange" />
        <StatCard label="Lab work in progress" value={lab.pending} hint={`${lab.awaitingReview} awaiting pathologist · ${lab.releasedToday} released today`} icon={FlaskConical} tone="violet" />
      </div>

      {/* Trend + range summary */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader
            title={`Clinic activity — last ${data.rangeDays} days`}
            subtitle={`Total for the period: ${metric === "appointments" ? `${trendTotal} appointments` : metric === "revenue" ? formatMoney(trendTotal) : `${trendTotal} lab orders`}`}
            action={
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5" role="group" aria-label="Trend metric">
                {([
                  ["appointments", "Appointments"],
                  ["revenue", "Revenue"],
                  ["labOrders", "Lab orders"],
                ] as [TrendMetric, string][]).map(([value, label]) => (
                  <button key={value} type="button" onClick={() => setMetric(value)} className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition", metric === value ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100")}>
                    {label}
                  </button>
                ))}
              </div>
            }
          />
          <div className="px-5 pb-5 pt-5">
            <BarChart data={trendData} formatValue={trendFormat} tone={metric === "revenue" ? "brand" : metric === "labOrders" ? "violet" : "sky"} height={170} />
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-4">
              <div><p className="text-xs text-slate-500">Appointments</p><p className="font-semibold text-slate-900">{r.appointments}</p></div>
              <div><p className="text-xs text-slate-500">Completed</p><p className="font-semibold text-slate-900">{r.completed} <span className="text-xs font-normal text-slate-500">({r.completionRate}%)</span></p></div>
              <div><p className="text-xs text-slate-500">Billed</p><p className="font-semibold text-slate-900">{formatMoney(r.billed)}</p></div>
              <div><p className="text-xs text-slate-500">Net collected</p><p className="font-semibold text-slate-900">{formatMoney(r.netCollected)}</p></div>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Diagnostics performance" subtitle="Laboratory & imaging across the selected scope" action={<Link href="/lab" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Open worklist <ArrowRight className="h-3.5 w-3.5" /></Link>} />
          <div className="space-y-4 px-5 py-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Pending orders</p><p className="mt-0.5 text-xl font-semibold text-slate-900">{lab.pending}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Avg turnaround (30d)</p><p className="mt-0.5 text-xl font-semibold text-slate-900">{formatHours(lab.avgTurnaroundHours)}</p></div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Most ordered tests (30 days)</p>
              {lab.topTests.length === 0 ? (
                <p className="text-sm text-slate-500">No lab orders yet.</p>
              ) : (
                <ul className="space-y-2">
                  {lab.topTests.map((test, idx) => {
                    const max = lab.topTests[0]?.count || 1;
                    return (
                      <li key={test.name}>
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="truncate text-slate-700">{test.name}</span>
                          <span className="shrink-0 text-xs font-medium text-slate-500">{test.count} orders</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.max(8, (test.count / max) * 100)}%`, opacity: 1 - idx * 0.12 }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* Branch breakdown */}
      <Card className="mt-6 overflow-hidden">
        <CardHeader title="Branch performance today" subtitle={isAdmin ? "Compare footfall, cashflow and diagnostics across branches" : "Your branch at a glance"} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left">
            <thead className="bg-slate-50/70">
              <tr>
                <th className="th">Branch</th>
                <th className="th">Doctors on duty</th>
                <th className="th">Appointments</th>
                <th className="th">Completed</th>
                <th className="th">Waiting</th>
                <th className="th">Revenue today</th>
                <th className="th">Pending lab</th>
                <th className="th">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.branches.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/60">
                  <td className="td">
                    <p className="font-medium text-slate-900">{b.name}</p>
                    <p className="text-xs text-slate-400">{b.code}</p>
                  </td>
                  <td className="td"><span className="font-medium text-slate-900">{b.doctorsOnDuty}</span> <span className="text-slate-400">/ {b.doctorsTotal}</span></td>
                  <td className="td">{b.appointmentsToday}</td>
                  <td className="td">{b.completedToday}</td>
                  <td className="td">{b.waitingNow > 0 ? <Badge tone="amber">{b.waitingNow} waiting</Badge> : <span className="text-slate-400">0</span>}</td>
                  <td className="td font-medium text-slate-900">{formatMoney(b.revenueToday)}</td>
                  <td className="td">{b.pendingLab > 0 ? <span>{b.pendingLab}{b.awaitingReview > 0 && <span className="ml-1.5 text-xs text-violet-600">({b.awaitingReview} to review)</span>}</span> : <span className="text-slate-400">0</span>}</td>
                  <td className="td">{formatMoney(b.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Doctors today */}
      <Card className="mt-6">
        <CardHeader title="Doctors today" subtitle="Who is on duty, who is consulting and how their lists look" action={<Link href="/schedules" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Manage schedules <ArrowRight className="h-3.5 w-3.5" /></Link>} />
        {data.doctorsToday.length === 0 ? (
          <EmptyState icon={Stethoscope} title="No active doctors in this scope" description="Add doctors from Staff Accounts and assign them to a branch." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.doctorsToday.map((doc) => (
              <li key={doc.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-800">
                    {doc.fullName.split(" ").map((p) => p[0]).slice(0, 2).join("")}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">Dr. {doc.fullName}</p>
                    <p className="truncate text-xs text-slate-500">{doc.specialization} · {doc.branchName ?? "—"}{doc.statusNote ? ` · ${doc.statusNote}` : ""}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <span className="text-xs text-slate-500">{doc.appointmentsToday} booked · {doc.completedToday} done{doc.waitingNow > 0 ? ` · ${doc.waitingNow} waiting` : ""}{doc.status === "AVAILABLE" && doc.nextSlotStart ? ` · next ${formatTime(doc.nextSlotStart)}` : ""}</span>
                  {doc.status === "IN_CONSULTATION" ? (
                    <Badge tone="violet" dot pulse>In consultation</Badge>
                  ) : doc.status === "AVAILABLE" ? (
                    <Badge tone="green" dot>On duty</Badge>
                  ) : (
                    <Badge tone="slate" dot>Off today</Badge>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-400">
        <span className="inline-flex items-center gap-1.5"><Activity className="h-3.5 w-3.5" /> Auto-refreshes every 30 seconds</span>
        <span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" /> All times shown in Dhaka time</span>
        <span>Snapshot generated {formatTime(data.generatedAt)}</span>
      </div>
    </div>
  );
}
