import { FlagBadge } from "./ui";
import { ageFromDob, formatDate, formatDateTime, formatTime } from "@/lib/format";
import { GENDER_LABELS } from "@/lib/constants";
import type { LabOrderDetail } from "@/lib/types";

/**
 * Printable diagnostic report. Used on the staff lab-order page and in the
 * patient portal. Wrap the surrounding page with a print button; the global
 * print stylesheet prints only `.print-area`.
 */
export function ReportDocument({ order }: { order: LabOrderDetail }) {
  const abnormal = order.items.filter((i) => i.flag && i.flag !== "NORMAL").length;
  return (
    <article className="print-area overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card">
      {/* Letterhead */}
      <header className="border-b-2 border-brand-700 px-6 py-5 sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xl font-semibold tracking-tight text-brand-800">MediFlow Diagnostics</p>
            <p className="mt-0.5 text-xs font-medium text-slate-600">{order.branch.name}</p>
            <p className="mt-0.5 max-w-xs text-xs leading-relaxed text-slate-500">{order.branch.address} · {order.branch.phone}</p>
          </div>
          <div className="text-right text-xs text-slate-600">
            <p className="text-sm font-semibold uppercase tracking-wider text-slate-800">Laboratory Report</p>
            <p className="mt-1">Report code: <span className="font-semibold text-slate-900">{order.reportCode}</span></p>
            <p>Released: {formatDateTime(order.releasedAt)}</p>
            <p>Order: {order.orderNumber}</p>
          </div>
        </div>
      </header>

      {/* Patient & sample details */}
      <section className="grid gap-x-8 gap-y-3 border-b border-slate-200 px-6 py-5 text-sm sm:grid-cols-2 sm:px-8">
        <dl className="space-y-1.5">
          <div className="flex gap-2"><dt className="w-28 shrink-0 text-xs text-slate-500">Patient</dt><dd className="font-semibold text-slate-900">{order.patient.fullName}</dd></div>
          <div className="flex gap-2"><dt className="w-28 shrink-0 text-xs text-slate-500">Patient ID</dt><dd className="text-slate-700">{order.patient.mrn}</dd></div>
          <div className="flex gap-2"><dt className="w-28 shrink-0 text-xs text-slate-500">Age / Sex</dt><dd className="text-slate-700">{ageFromDob(order.patient.dateOfBirth)} yrs · {GENDER_LABELS[order.patient.gender]} · DOB {formatDate(order.patient.dateOfBirth)}</dd></div>
          <div className="flex gap-2"><dt className="w-28 shrink-0 text-xs text-slate-500">Contact</dt><dd className="text-slate-700">{order.patient.phone}</dd></div>
        </dl>
        <dl className="space-y-1.5">
          <div className="flex gap-2"><dt className="w-28 shrink-0 text-xs text-slate-500">Referred by</dt><dd className="text-slate-700">{order.doctor ? `Dr. ${order.doctor.fullName} (${order.doctor.specialization})` : "Walk-in / self-referred"}</dd></div>
          <div className="flex gap-2"><dt className="w-28 shrink-0 text-xs text-slate-500">Sample barcode</dt><dd className="font-mono text-xs text-slate-700">{order.sampleBarcode ?? "—"}</dd></div>
          <div className="flex gap-2"><dt className="w-28 shrink-0 text-xs text-slate-500">Collected</dt><dd className="text-slate-700">{order.collectedAt ? formatDateTime(order.collectedAt) : "—"}</dd></div>
          <div className="flex gap-2"><dt className="w-28 shrink-0 text-xs text-slate-500">Reported</dt><dd className="text-slate-700">{order.releasedAt ? formatDateTime(order.releasedAt) : "—"}</dd></div>
        </dl>
      </section>

      {/* Results */}
      <section className="px-6 py-5 sm:px-8">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Investigation</th>
                <th className="py-2 pr-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Result</th>
                <th className="py-2 pr-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Reference range</th>
                <th className="py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Flag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-slate-900">{item.testName}</p>
                    <p className="text-xs text-slate-400">{item.testCode}</p>
                  </td>
                  <td className="py-3 pr-4">
                    <span className={item.flag === "CRITICAL" ? "font-semibold text-rose-700" : item.flag === "HIGH" || item.flag === "LOW" ? "font-semibold text-amber-800" : "font-semibold text-slate-900"}>
                      {item.resultValue ?? "—"}
                    </span>{" "}
                    <span className="text-xs text-slate-500">{item.resultUnit ?? ""}</span>
                  </td>
                  <td className="py-3 pr-4 text-xs text-slate-600">{item.referenceRange ?? "—"}</td>
                  <td className="py-3"><FlagBadge flag={item.flag} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {abnormal > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            {abnormal} result{abnormal === 1 ? "" : "s"} flagged outside the reference range. Please correlate clinically.
          </p>
        )}
      </section>

      {/* Pathologist note & signature */}
      <section className="border-t border-slate-200 px-6 py-5 sm:px-8">
        {order.reviewNote && (
          <div className="mb-5 rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Pathologist&apos;s note</p>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">{order.reviewNote}</p>
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="border-t border-slate-400 pt-1.5 text-sm font-semibold italic text-slate-900">{order.people.reviewedBy ? `${order.people.reviewedBy}` : "—"}</p>
            <p className="text-xs text-slate-500">Verified &amp; released by · Pathologist</p>
            {order.releasedAt && <p className="text-xs text-slate-500">{formatDateTime(order.releasedAt)}</p>}
          </div>
          <div className="text-right text-xs text-slate-500">
            <p>Sample collected by {order.people.collectedBy ?? "—"}</p>
            <p>Results entered by {order.people.submittedBy ?? "—"}</p>
            {order.collectedAt && <p>Collected at {formatTime(order.collectedAt)}</p>}
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-slate-50 px-6 py-4 text-[11px] leading-relaxed text-slate-500 sm:px-8">
        This is a computer-generated report verified electronically by a registered pathologist. Results relate only to the sample received. Reference ranges may vary by laboratory method; treat values outside the range in the context of the patient&apos;s clinical picture. MediFlow is a fictional demonstration clinic — all names and results are sample data.
      </footer>
    </article>
  );
}
