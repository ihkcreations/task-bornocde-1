"use client";

import Link from "next/link";
import useSWR from "swr";
import {
  ArrowRight,
  BellRing,
  CalendarDays,
  CalendarPlus,
  Clock3,
  FileCheck2,
  FlaskConical,
  MapPin,
  ReceiptText,
  Stethoscope,
  UserRound,
  Wallet,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useSession } from "@/components/session-context";
import { useLiveQueue } from "@/hooks/use-live-queue";
import {
  Alert,
  AppointmentStatusBadge,
  Badge,
  Button,
  Card,
  CardHeader,
  InvoiceStatusBadge,
  LoadingBlock,
  PageHeader,
  StatCard,
  buttonStyles,
  cn,
} from "@/components/ui";
import { formatDate, formatDateTime, formatMoney, formatSlotRange, formatTime, relativeTime, todayDhaka, toDhakaParts } from "@/lib/format";
import type { AppointmentStatus } from "@/lib/constants";
import type { LabOrderRow, PatientDetail, QueuePublicData } from "@/lib/types";

interface PortalAppointment {
  id: string;
  doctorId: string;
  doctorName: string;
  branchName: string;
  appointmentDate: string;
  slotStart: string;
  slotEnd: string;
  tokenNumber: number;
  status: AppointmentStatus;
  invoice: { id: string; invoiceNumber: string; status: "UNPAID" | "PARTIALLY_PAID" | "PAID" | "CANCELLED"; total: number; paidAmount: number; balanceDue: number } | null;
}

function greeting(): string {
  const hour = toDhakaParts(new Date()).hour;
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function PortalHome() {
  const user = useSession();
  const today = todayDhaka();
  const { data: patientData, error: patientError, isLoading: patientLoading } = useSWR<{ patient: PatientDetail }>(user.patientId ? `/api/patients/${user.patientId}` : null);
  const { data: reportsData } = useSWR<{ items: LabOrderRow[] }>("/api/lab-orders");
  const patient = patientData?.patient;

  const todayAppt = patient?.appointments.find((a) => a.appointmentDate === today && ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION"].includes(a.status));
  const nextAppt = patient?.appointments
    .filter((a) => (a.appointmentDate > today || (a.appointmentDate === today && ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION"].includes(a.status))) && ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION"].includes(a.status))
    .sort((a, b) => new Date(a.slotStart).getTime() - new Date(b.slotStart).getTime())[0];
  const reports = reportsData?.items ?? [];
  const openInvoices = patient?.invoices.filter((i) => i.status === "UNPAID" || i.status === "PARTIALLY_PAID").length ?? 0;

  if (!user.patientId) {
    return (
      <Alert tone="amber" title="Your account is not linked to a patient record">
        Please contact reception to link your portal account to your medical record.
      </Alert>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow={formatDate(today, "long")}
        title={`${greeting()}, ${user.fullName.split(" ")[0]}`}
        description="Your visits, live serial queue, reports and bills — all in one place."
        actions={
          <>
            <Link href="/portal/appointments" className={buttonStyles("primary", "md")}><CalendarPlus className="h-4 w-4" /> Book appointment</Link>
            <Link href="/portal/reports" className={buttonStyles("outline", "md")}><FileCheck2 className="h-4 w-4" /> My reports</Link>
          </>
        }
      />

      {patientError && !patient && <Alert tone="red" title="Could not load your profile">{String((patientError as Error)?.message ?? "Please try again.")}</Alert>}
      {patientLoading && !patient && <LoadingBlock label="Loading your health summary…" />}

      {patient && (
        <>
          {todayAppt ? (
            <TodayVisitCard appointment={todayAppt} />
          ) : (
            <Card className="mb-6 border-brand-200 bg-gradient-to-br from-brand-50 to-white p-5 sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-sm ring-1 ring-brand-100"><CalendarDays className="h-5 w-5" /></span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">No visit booked for today</p>
                    <p className="mt-0.5 text-sm text-slate-600">
                      {nextAppt ? `Your next appointment is with Dr. ${nextAppt.doctorName} on ${formatDate(nextAppt.appointmentDate, "weekday")} at ${formatTime(nextAppt.slotStart)}.` : "Feeling unwell? Find an available doctor and book a slot in seconds."}
                    </p>
                  </div>
                </div>
                <Link href="/portal/appointments" className={buttonStyles("primary", "md")}><CalendarPlus className="h-4 w-4" /> {nextAppt ? "View appointments" : "Book appointment"}</Link>
              </div>
            </Card>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Upcoming appointments" value={patient.appointments.filter((a) => a.appointmentDate >= today && ["SCHEDULED", "CHECKED_IN"].includes(a.status)).length} hint={nextAppt ? `Next: ${formatDate(nextAppt.appointmentDate)} · ${formatTime(nextAppt.slotStart)}` : "Nothing booked yet"} icon={CalendarDays} tone="brand" />
            <StatCard label="Reports available" value={reports.length} hint={reports[0] ? `Latest ${reports[0].reportCode ?? reports[0].orderNumber} · ${relativeTime(reports[0].releasedAt ?? reports[0].createdAt)}` : "Released reports appear here"} icon={FlaskConical} tone="green" />
            <StatCard label="Outstanding balance" value={formatMoney(patient.outstandingBalance)} hint={openInvoices > 0 ? `${openInvoices} open invoice${openInvoices === 1 ? "" : "s"} — pay at reception` : "You're all settled"} icon={Wallet} tone={patient.outstandingBalance > 0 ? "amber" : "green"} />
            <StatCard label="Patient ID" value={patient.mrn} hint={`${patient.age} yrs · ${patient.bloodGroup ?? "Blood group unknown"} · ${patient.registrationBranch.name.replace("MediFlow ", "")}`} icon={UserRound} tone="slate" />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {/* Next appointment */}
            <Card>
              <CardHeader
                title="Next appointment"
                subtitle={nextAppt && nextAppt.appointmentDate === today ? "Today's visit" : "Your upcoming visit"}
                action={<Link href="/portal/appointments" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Manage all <ArrowRight className="h-3.5 w-3.5" /></Link>}
              />
              {nextAppt ? (
                <div className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><Stethoscope className="h-5 w-5" /></span>
                      <div>
                        <p className="text-base font-semibold text-slate-900">Dr. {nextAppt.doctorName}</p>
                        <p className="text-sm text-slate-500">{nextAppt.branchName}</p>
                      </div>
                    </div>
                    <AppointmentStatusBadge status={nextAppt.status} />
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <div className="rounded-xl bg-slate-50 px-3 py-2.5"><dt className="text-xs text-slate-500">Date</dt><dd className="mt-0.5 font-medium text-slate-900">{formatDate(nextAppt.appointmentDate, "weekday")}</dd></div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2.5"><dt className="text-xs text-slate-500">Time</dt><dd className="mt-0.5 font-medium text-slate-900">{formatSlotRange(nextAppt.slotStart, nextAppt.slotEnd)}</dd></div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2.5"><dt className="text-xs text-slate-500">Token</dt><dd className="mt-0.5 font-semibold text-brand-700">#{nextAppt.tokenNumber}</dd></div>
                  </dl>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    {nextAppt.invoice ? (
                      nextAppt.invoice.status === "PAID" ? (
                        <Badge tone="green" dot>Consultation fee paid</Badge>
                      ) : nextAppt.invoice.status === "CANCELLED" ? (
                        <Badge tone="slate">Invoice cancelled</Badge>
                      ) : (
                        <Badge tone="amber">Pay {formatMoney(nextAppt.invoice.balanceDue)} at reception</Badge>
                      )
                    ) : <span />}
                    <Link href="/portal/appointments" className="text-xs font-medium text-brand-700 hover:underline">Reschedule or cancel →</Link>
                  </div>
                  {nextAppt.appointmentDate === today && (
                    <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5" /> Check in at reception when you arrive — your live position appears at the top of this page.</p>
                  )}
                </div>
              ) : (
                <div className="p-5">
                  <p className="text-sm text-slate-600">You have no upcoming appointment. Browse our consultants and book a convenient slot.</p>
                  <Link href="/portal/appointments" className={buttonStyles("primary", "sm", "mt-3")}><CalendarPlus className="h-4 w-4" /> Book an appointment</Link>
                </div>
              )}
            </Card>

            {/* Reports */}
            <Card>
              <CardHeader title="My lab reports" subtitle="Released & verified by our pathologists" action={<Link href="/portal/reports" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">All reports <ArrowRight className="h-3.5 w-3.5" /></Link>} />
              {reports.length === 0 ? (
                <div className="p-5">
                  <p className="text-sm text-slate-600">No reports yet. When a pathologist releases a report for you, it will appear here and you&apos;ll get a notification.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {reports.slice(0, 3).map((r) => (
                    <li key={r.id}>
                      <Link href={`/portal/reports/${r.id}`} className="flex items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-slate-50">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><FileCheck2 className="h-4 w-4" /></span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">{r.reportCode ?? r.orderNumber}</p>
                            <p className="truncate text-xs text-slate-500">{r.tests.join(", ")}</p>
                            <p className="text-[11px] text-slate-400">Released {r.releasedAt ? formatDate(r.releasedAt.slice(0, 10)) : "—"} · {r.branch.name.replace("MediFlow ", "")}</p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {r.abnormalCount > 0 && <Badge tone="amber">{r.abnormalCount} flagged</Badge>}
                          <ArrowRight className="h-4 w-4 text-slate-300" />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="mt-6">
            <CardHeader title="Quick links" subtitle="Everything you can do from your portal" />
            <div className="grid gap-3 p-5 sm:grid-cols-3">
              <Link href="/portal/appointments" className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-brand-300 hover:bg-brand-50/40">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><CalendarDays className="h-5 w-5" /></span>
                <span><span className="block text-sm font-semibold text-slate-900">Book &amp; manage visits</span><span className="block text-xs text-slate-500">Pick a doctor, date and slot</span></span>
              </Link>
              <Link href="/portal/reports" className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-brand-300 hover:bg-brand-50/40">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><FileCheck2 className="h-5 w-5" /></span>
                <span><span className="block text-sm font-semibold text-slate-900">Read lab reports</span><span className="block text-xs text-slate-500">Download or print anytime</span></span>
              </Link>
              <Link href="/portal/invoices" className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-brand-300 hover:bg-brand-50/40">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><ReceiptText className="h-5 w-5" /></span>
                <span><span className="block text-sm font-semibold text-slate-900">Bills &amp; receipts</span><span className="block text-xs text-slate-500">See what&apos;s paid and due</span></span>
              </Link>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Today's visit + live queue tracker
// ---------------------------------------------------------------------------
function TodayVisitCard({ appointment }: { appointment: PortalAppointment }) {
  return (
    <Card className="mb-6 overflow-hidden border-brand-200">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-brand-100 bg-gradient-to-r from-brand-50 to-white px-5 py-4 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-sm"><Stethoscope className="h-5 w-5" /></span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Today&apos;s visit</p>
            <p className="text-lg font-semibold tracking-tight text-slate-900">Dr. {appointment.doctorName}</p>
            <p className="text-sm text-slate-500">{appointment.branchName} · {formatSlotRange(appointment.slotStart, appointment.slotEnd)}</p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <AppointmentStatusBadge status={appointment.status} />
          <p className="text-xs text-slate-500">Your token <span className="text-base font-semibold text-brand-700">#{appointment.tokenNumber}</span></p>
          {appointment.invoice && appointment.invoice.status !== "PAID" && appointment.invoice.status !== "CANCELLED" && (
            <Badge tone="amber">{formatMoney(appointment.invoice.balanceDue)} payable at reception</Badge>
          )}
        </div>
      </div>
      <div className="p-5 sm:p-6">
        <PatientQueueTracker appointment={appointment} />
      </div>
    </Card>
  );
}

function PatientQueueTracker({ appointment }: { appointment: PortalAppointment }) {
  const today = todayDhaka();
  const { data, isLoading, connected, error, refresh } = useLiveQueue<QueuePublicData>(appointment.doctorId, today, "public");

  if (isLoading && !data) {
    return <LoadingBlock label="Connecting to the live queue…" />;
  }
  if (error && !data) {
    return (
      <Alert tone="red" title="Live queue unavailable">
        We could not load the queue right now. Please check in at reception.{" "}
        <button type="button" className="font-semibold underline" onClick={refresh}>Retry</button>
      </Alert>
    );
  }
  if (!data) return null;

  const myToken = appointment.tokenNumber;
  const current = data.current;
  const inRoomNow = appointment.status === "IN_CONSULTATION" || (current?.tokenNumber === myToken && appointment.status !== "COMPLETED");
  const waitingEntry = data.waiting.find((w) => w.tokenNumber === myToken);
  const aheadOfMe = waitingEntry ? data.waiting.filter((w) => w.position < waitingEntry.position) : [];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Live OPD queue</p>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset", connected ? "bg-emerald-50 text-emerald-700 ring-emerald-600/15" : "bg-amber-50 text-amber-800 ring-amber-600/20")}>
          {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {connected ? "Live — updates automatically" : "Reconnecting…"}
        </span>
      </div>

      {inRoomNow ? (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 via-brand-800 to-brand-950 p-6 text-white">
          <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
          <div className="relative flex flex-wrap items-center gap-5">
            <span className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white text-2xl font-semibold text-brand-800">
              <span className="absolute inline-flex h-full w-full animate-pulse-ring rounded-full bg-white/50" />
              #{String(myToken).padStart(2, "0")}
            </span>
            <div>
              <p className="text-xl font-semibold tracking-tight">It&apos;s your turn!</p>
              <p className="mt-1 text-sm text-brand-50/90">Please proceed to Dr. {appointment.doctorName}&apos;s room now{current?.startedAt ? ` — the consultation started at ${formatTime(current.startedAt)}` : ""}.</p>
              <p className="mt-2 text-xs text-brand-100/75">If you stepped away, inform reception immediately so your turn is not skipped.</p>
            </div>
          </div>
        </div>
      ) : appointment.status === "CHECKED_IN" && waitingEntry ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-gradient-to-br from-brand-700 to-brand-900 p-4 text-white">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-100/80">Your position</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight">#{waitingEntry.position}</p>
              <p className="text-xs text-brand-50/80">{aheadOfMe.length === 0 ? "You are next!" : `${aheadOfMe.length} patient${aheadOfMe.length === 1 ? "" : "s"} ahead of you`}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Now serving</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">{current ? `#${String(current.tokenNumber).padStart(2, "0")}` : "—"}</p>
              <p className="text-xs text-slate-500">{current ? `In consultation · ~${Math.max(1, current.remainingMinutes)} min left (est.)` : "Doctor is about to start"}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Estimated time</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">{formatTime(waitingEntry.estimatedStart)}</p>
              <p className="flex items-center gap-1 text-xs text-slate-500"><Clock3 className="h-3.5 w-3.5" /> about {waitingEntry.estimatedWaitMinutes} min from now</p>
            </div>
          </div>

          {/* Token trail */}
          <div className="mt-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Queue ahead of you</p>
            <div className="flex flex-wrap items-center gap-2">
              {current && <TokenPill token={current.tokenNumber} state="done" label="In room" />}
              {aheadOfMe.map((w) => (
                <TokenPill key={w.tokenNumber} token={w.tokenNumber} state="ahead" label={`~${w.estimatedWaitMinutes}m`} />
              ))}
              <TokenPill token={myToken} state="you" label="You" />
            </div>
          </div>
          <p className="mt-4 text-sm text-slate-600">
            You can wait anywhere in the clinic — this screen keeps updating by itself. Please return to the waiting area when your position reaches <span className="font-semibold text-slate-900">#1</span>.
          </p>
        </>
      ) : appointment.status === "CHECKED_IN" && !waitingEntry ? (
        <Alert tone="blue" title="You're checked in">
          We&apos;re fetching your position in the queue. If this stays here, please confirm your check-in at reception.{" "}
          <button type="button" className="font-semibold underline" onClick={refresh}>Refresh</button>
        </Alert>
      ) : (
        <>
          <div className="rounded-2xl border border-dashed border-brand-300 bg-brand-50/50 p-5">
            <p className="text-base font-semibold text-slate-900">You&apos;re booked for {formatTime(appointment.slotStart)} — token #{myToken}</p>
            <p className="mt-1 text-sm text-slate-600">Please check in at the reception desk when you arrive. Once checked in, your live position and estimated time will appear right here — no need to keep asking at the desk.</p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 px-3.5 py-3"><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Now serving</p><p className="mt-0.5 text-xl font-semibold text-slate-900">{current ? `#${current.tokenNumber}` : "—"}</p></div>
            <div className="rounded-xl bg-slate-50 px-3.5 py-3"><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Waiting</p><p className="mt-0.5 text-xl font-semibold text-slate-900">{data.stats.waitingCount}</p></div>
            <div className="rounded-xl bg-slate-50 px-3.5 py-3"><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Completed</p><p className="mt-0.5 text-xl font-semibold text-slate-900">{data.stats.completedCount}</p></div>
            <div className="rounded-xl bg-slate-50 px-3.5 py-3"><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Avg consultation</p><p className="mt-0.5 text-xl font-semibold text-slate-900">{data.stats.avgConsultationMinutes} min</p></div>
          </div>
          <p className="mt-3 flex items-start gap-2 text-xs text-slate-500"><BellRing className="mt-0.5 h-3.5 w-3.5 shrink-0" /> When the doctor calls your token you&apos;ll receive a notification and this card turns into a “It&apos;s your turn” alert.</p>
        </>
      )}

      <p className="mt-4 text-[11px] text-slate-400">Queue updated {formatDateTime(data.generatedAt)} · times are estimates based on the doctor&apos;s average consultation length and can change if a case is complex.</p>
    </div>
  );
}

function TokenPill({ token, state, label }: { token: number; state: "done" | "ahead" | "you"; label: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold", state === "you" ? "bg-brand-600 text-white shadow-sm" : state === "done" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600")}>
      #{token}
      <span className={cn("text-[10px] font-medium", state === "you" ? "text-brand-50/85" : "text-slate-400")}>{label}</span>
    </span>
  );
}

void Button;
