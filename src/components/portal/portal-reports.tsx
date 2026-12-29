"use client";

import Link from "next/link";
import useSWR from "swr";
import { ArrowLeft, ArrowRight, FileCheck2, FlaskConical, Printer } from "lucide-react";
import { ReportDocument } from "@/components/report-document";
import { Alert, Badge, EmptyState, LoadingBlock, PageHeader, buttonStyles } from "@/components/ui";
import { errorMessage } from "@/lib/client";
import { formatDate, formatDateTime } from "@/lib/format";
import type { LabOrderDetail, LabOrderRow } from "@/lib/types";

export function PortalReports() {
  const { data, error, isLoading, mutate } = useSWR<{ items: LabOrderRow[] }>("/api/lab-orders");

  return (
    <div>
      <PageHeader
        title="My lab reports"
        description="Only reports verified and released by our pathologist appear here. Each report stays available so you never need to visit the centre to collect a copy again."
      />
      {error && !data && <Alert tone="red" title="Could not load your reports">{errorMessage(error)} <button type="button" className="font-semibold underline" onClick={() => void mutate()}>Try again</button></Alert>}
      {isLoading && !data ? (
        <LoadingBlock label="Loading your reports…" />
      ) : !data || data.items.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FileCheck2}
            title="No reports yet"
            description="When you give a sample at the lab, the report appears here as soon as a pathologist verifies and releases it. You'll also receive a notification."
            action={<Link href="/portal/appointments" className={buttonStyles("outline", "md")}>Book an appointment</Link>}
          />
        </div>
      ) : (
        <ul className="space-y-4">
          {data.items.map((r) => (
            <li key={r.id}>
              <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"><FileCheck2 className="h-6 w-6" /></span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
                      {r.reportCode ?? r.orderNumber}
                      {r.abnormalCount > 0 ? <Badge tone="amber">{r.abnormalCount} flagged value{r.abnormalCount === 1 ? "" : "s"}</Badge> : <Badge tone="green">All within range</Badge>}
                    </p>
                    <p className="mt-0.5 text-sm text-slate-700">{r.tests.join(", ")}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Order {r.orderNumber} · {r.branch.name.replace("MediFlow ", "")}{r.doctorName ? ` · referred by Dr. ${r.doctorName}` : ""} · released {r.releasedAt ? formatDate(r.releasedAt.slice(0, 10), "weekday") : "—"}
                    </p>
                  </div>
                </div>
                <Link href={`/portal/reports/${r.id}`} className={buttonStyles("primary", "md", "shrink-0")}>
                  View report <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PortalReportView({ id }: { id: string }) {
  const { data, error, isLoading } = useSWR<{ order: LabOrderDetail }>(`/api/portal/reports/${id}`);
  const order = data?.order;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/portal/reports" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> All reports</Link>
        {order && <button type="button" onClick={() => window.print()} className={buttonStyles("outline", "md")}><Printer className="h-4 w-4" /> Print / Save PDF</button>}
      </div>

      {isLoading && !order && <LoadingBlock label="Loading your report…" />}

      {error && !order && (
        <div className="card">
          <EmptyState
            icon={FlaskConical}
            title="This report isn't available"
            description="The report may still be awaiting pathologist verification, or the link is incorrect. You'll be notified as soon as it is released."
            action={<Link href="/portal/reports" className={buttonStyles("outline", "md")}>Back to my reports</Link>}
          />
        </div>
      )}

      {order && (
        <>
          <ReportDocument order={order} />
          <p className="mt-4 text-xs text-slate-500">
            Questions about a result? Share this report with your doctor at your next visit or book a follow-up from{" "}
            <Link href="/portal/appointments" className="font-medium text-brand-700 hover:underline">My appointments</Link>. Verified {formatDateTime(order.releasedAt)}.
          </p>
        </>
      )}
    </div>
  );
}
