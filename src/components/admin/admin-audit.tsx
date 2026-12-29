"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ScrollText, Search } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Input, LoadingBlock, PageHeader, RoleBadge, Select, cn } from "@/components/ui";
import { errorMessage, qs } from "@/lib/client";
import { formatDateTime } from "@/lib/format";
import type { AuditLogRow } from "@/lib/types";

const ENTITY_TYPES = ["Appointment", "Invoice", "LabOrder", "Patient", "User", "DoctorSchedule", "ScheduleOverride", "DoctorProfile", "LabTest", "Branch"];
const ACTIONS = [
  "BOOK", "CHECK_IN", "START_CONSULTATION", "COMPLETE_CONSULTATION", "CANCEL", "RESCHEDULE", "MARK_NO_SHOW", "SCHEDULE_CHANGED",
  "PAYMENT_RECORDED", "REFUND_ISSUED", "DISCOUNT_APPLIED", "CREATE", "UPDATE", "DELETE", "COLLECT_SAMPLE", "START_PROCESSING",
  "SUBMIT_RESULTS", "RELEASE", "REJECT", "LOGIN", "LOGIN_FAILED", "SELF_REGISTERED", "PORTAL_LINKED",
];

const ACTION_TONES: Record<string, "green" | "red" | "amber" | "violet" | "blue" | "slate" | "brand"> = {
  BOOK: "blue", CHECK_IN: "amber", START_CONSULTATION: "violet", COMPLETE_CONSULTATION: "green", CANCEL: "red", RESCHEDULE: "amber",
  MARK_NO_SHOW: "red", SCHEDULE_CHANGED: "amber", PAYMENT_RECORDED: "green", REFUND_ISSUED: "red", DISCOUNT_APPLIED: "amber",
  CREATE: "green", UPDATE: "blue", DELETE: "red", COLLECT_SAMPLE: "blue", START_PROCESSING: "amber", SUBMIT_RESULTS: "violet",
  RELEASE: "green", REJECT: "red", LOGIN: "slate", LOGIN_FAILED: "red", SELF_REGISTERED: "brand", PORTAL_LINKED: "brand", CANCEL_APPOINTMENT: "red",
};

interface AuditResponse {
  items: AuditLogRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 80)}…` : value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function AdminAudit() {
  const [entityType, setEntityType] = useState("");
  const [action, setAction] = useState("");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const key = `/api/admin/audit-logs${qs({ entityType: entityType || undefined, action: action || undefined, q: debounced || undefined, page, limit: 25 })}`;
  const { data, error, isLoading, isValidating, mutate } = useSWR<AuditResponse>(key);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearFilters() {
    setEntityType("");
    setAction("");
    setQuery("");
    setPage(1);
  }

  const hasFilters = Boolean(entityType || action || debounced);
  const items = data?.items ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Audit trail"
        description="An append-only log of every sensitive action: who did what, when, on which record, why — and the before/after values for changes. Nothing here can be edited or deleted from the app."
        actions={<Button variant="outline" onClick={() => void mutate()} loading={isValidating}>Refresh</Button>}
      />

      <Card className="mb-5 p-4">
        <div className="grid gap-3 md:grid-cols-[200px_220px_1fr_auto]">
          <Select value={entityType} onChange={(e) => { setEntityType(e.target.value); setPage(1); }} aria-label="Filter by record type">
            <option value="">All record types</option>
            {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
          <Select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} aria-label="Filter by action">
            <option value="">All actions</option>
            {ACTIONS.map((a) => <option key={a} value={a}>{a.replace(/_/g, " ")}</option>)}
          </Select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search summary, actor name, reason…" className="pl-9" aria-label="Search audit trail" />
          </div>
          {hasFilters && <Button variant="ghost" onClick={clearFilters}>Clear filters</Button>}
        </div>
      </Card>

      {error && !data && <Alert tone="red" title="Could not load the audit trail">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button></Alert>}

      <Card className="overflow-hidden">
        {isLoading && !data ? (
          <LoadingBlock label="Loading audit entries…" />
        ) : items.length === 0 ? (
          <EmptyState icon={ScrollText} title="No audit entries match" description="Try clearing the filters or searching for a different term." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] text-left">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="th">When</th>
                    <th className="th">Actor</th>
                    <th className="th">Action</th>
                    <th className="th">Record</th>
                    <th className="th">Summary</th>
                    <th className="th w-24 text-right">Changes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((log) => {
                    const isOpen = expanded.has(log.id);
                    const diffEntries = log.diff ? Object.entries(log.diff) : [];
                    return (
                      <FragmentRow key={log.id}>
                        <tr className="align-top hover:bg-slate-50/60">
                          <td className="td whitespace-nowrap">
                            <p className="text-xs font-medium text-slate-700">{formatDateTime(log.createdAt)}</p>
                            {log.ipAddress && <p className="text-[11px] text-slate-400">IP {log.ipAddress}</p>}
                          </td>
                          <td className="td">
                            <p className="text-sm font-medium text-slate-900">{log.actorName}</p>
                            {log.actorRole && <div className="mt-0.5"><RoleBadge role={log.actorRole} /></div>}
                            {log.branchName && <p className="mt-0.5 text-[11px] text-slate-400">{log.branchName.replace("MediFlow ", "")}</p>}
                          </td>
                          <td className="td"><Badge tone={ACTION_TONES[log.action] ?? "slate"}>{log.action.replace(/_/g, " ")}</Badge></td>
                          <td className="td">
                            <p className="text-xs font-medium text-slate-700">{log.entityType}</p>
                            <p className="font-mono text-[11px] text-slate-400" title={log.entityId}>{log.entityId.length > 14 ? `${log.entityId.slice(0, 12)}…` : log.entityId}</p>
                          </td>
                          <td className="td">
                            <p className="max-w-xl text-sm leading-snug text-slate-700">{log.summary}</p>
                            {log.reason && <p className="mt-1 text-xs text-amber-800">Reason: {log.reason}</p>}
                          </td>
                          <td className="td text-right">
                            {diffEntries.length > 0 ? (
                              <button type="button" onClick={() => toggle(log.id)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50" aria-expanded={isOpen}>
                                {diffEntries.length} field{diffEntries.length === 1 ? "" : "s"} {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                              </button>
                            ) : (
                              <span className="text-xs text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                        {isOpen && diffEntries.length > 0 && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={6} className="px-4 pb-4 pt-1">
                              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                                <table className="w-full text-left text-xs">
                                  <thead className="bg-slate-50">
                                    <tr><th className="th !py-2">Field</th><th className="th !py-2">Before</th><th className="th !py-2">After</th></tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {diffEntries.map(([field, change]) => (
                                      <tr key={field}>
                                        <td className="px-4 py-2 font-medium text-slate-700">{field}</td>
                                        <td className="px-4 py-2 text-rose-700"><span className="break-all">{formatValue((change as { from: unknown }).from)}</span></td>
                                        <td className="px-4 py-2 text-emerald-800"><span className="break-all">{formatValue((change as { to: unknown }).to)}</span></td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </FragmentRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              <span>{data!.total.toLocaleString()} entries · page {data!.page} of {data!.totalPages}</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft className="h-3.5 w-3.5" /> Previous</Button>
                <Button variant="outline" size="sm" disabled={page >= data!.totalPages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight className="h-3.5 w-3.5" /></Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

void cn;
