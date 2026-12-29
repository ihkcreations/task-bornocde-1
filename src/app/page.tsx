import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BellRing,
  CalendarCheck2,
  CalendarClock,
  ClipboardList,
  CreditCard,
  FileCheck2,
  FlaskConical,
  HeartPulse,
  History,
  KeyRound,
  LockKeyhole,
  Microscope,
  Quote,
  ReceiptText,
  ShieldCheck,
  Stethoscope,
  UserRound,
  Users,
  Wifi,
} from "lucide-react";
import { getSessionUser, homeForRole } from "@/server/auth";

const DEMO_PASSWORD = "Demo@1234";

const DEMO_ACCOUNTS = [
  { role: "Administrator", email: "admin@mediflow.test", name: "Nusrat Jahan", icon: ShieldCheck, description: "Branch analytics, finance, schedules, staff accounts and the audit trail." },
  { role: "Receptionist", email: "reception.uttara@mediflow.test", name: "Farhana Akter", icon: ClipboardList, description: "Register patients, book & check in, run the live queue, take payments and refunds." },
  { role: "Doctor", email: "doctor.medicine@mediflow.test", name: "Dr. Arif Hossain", icon: Stethoscope, description: "Own queue, call the next patient, complete consultations and order lab tests." },
  { role: "Lab Technician", email: "lab.uttara@mediflow.test", name: "Rakib Hasan", icon: FlaskConical, description: "Collect samples after payment, process tests and submit results for review." },
  { role: "Pathologist", email: "path.uttara@mediflow.test", name: "Dr. Salma Khatun", icon: Microscope, description: "Verify results, release reports to patients or return them for correction." },
  { role: "Patient", email: "patient@mediflow.test", name: "Rahim Uddin", icon: UserRound, description: "Book & reschedule, follow the live serial queue and read released reports." },
];

const PROBLEMS = [
  {
    icon: CalendarCheck2,
    title: "Appointments that actually hold",
    problem: "Double-booked slots, unavailable doctors and long waits despite confirmed appointments.",
    solution: "Schedules are generated from weekly sessions plus day-specific overrides. Booking runs under a per-doctor-day lock and a partial unique index, so two receptionists can never take the same slot.",
  },
  {
    icon: Wifi,
    title: "A live queue patients can trust",
    problem: "Patients crowd reception asking for their serial, then miss their turn while waiting elsewhere.",
    solution: "Checked-in patients are served in token order. Every change streams over Server-Sent Events to staff boards and patient phones — with position, patients ahead and an ETA learned from the doctor's real consultation times.",
  },
  {
    icon: CalendarClock,
    title: "Schedule changes without the phone marathon",
    problem: "When a doctor takes emergency leave, reception calls every affected patient one by one.",
    solution: "Mark a day off or modified hours once. Affected appointments flip to Needs reschedule, patients get notified instantly, reception gets a focused call list and every change is audited.",
  },
  {
    icon: FlaskConical,
    title: "Diagnostics from sample to report",
    problem: "Patients phone for report status; completed reports sit undelivered; nobody can see where a sample is.",
    solution: "A strict workflow — ordered → sample collected → processing → awaiting review → released — with a payment gate before collection, entered results, and a pathologist-only release. Patients only ever see released reports.",
  },
  {
    icon: ReceiptText,
    title: "Billing that adds up",
    problem: "Discounts, partial payments, dues and refunds live in spreadsheets, so reports never reconcile.",
    solution: "Every consultation and lab order creates an invoice. Payments, refunds and discounts are validated server-side in locked transactions; overpayment and over-refunding are impossible; finance summaries and CSV export are always current.",
  },
  {
    icon: History,
    title: "One record, every branch, full accountability",
    problem: "Patients re-register at other branches; simultaneous edits overwrite each other with no trace of who changed what.",
    solution: "Patients have one organisation-wide MRN. Edits use optimistic locking — a stale save returns the latest data instead of overwriting. Every sensitive action lands in an append-only audit log with actor, reason and before/after values.",
  },
];

const ROLES_FEATURES = [
  { icon: LockKeyhole, title: "Server-side access control", text: "Six roles, branch isolation and ownership checks enforced on every API route — the UI merely reflects what the server already permits." },
  { icon: ShieldCheck, title: "Hardened sessions", text: "Opaque session tokens stored hashed, httpOnly SameSite cookies, progressive lockout after repeated failed sign-ins and session revocation on password reset." },
  { icon: Activity, title: "Safe under concurrency", text: "PostgreSQL advisory locks, unique partial indexes and optimistic version checks keep slots, queues, payments and lab orders consistent when staff act at once." },
  { icon: FileCheck2, title: "Documented and tested", text: "OpenAPI 3.0 docs with Swagger UI, automated tests for scheduling, queue ETAs, billing rules and the lab state machine, plus a seeded fictional dataset." },
];

export default async function LandingPage() {
  const user = await getSessionUser();

  return (
    <div className="min-h-screen bg-white">
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <HeartPulse className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-lg font-semibold tracking-tight text-slate-900">MediFlow</span>
          </Link>
          <nav className="hidden items-center gap-6 whitespace-nowrap text-sm font-medium text-slate-600 lg:flex">
            <a href="#problems" className="hover:text-slate-900">What it solves</a>
            <a href="#reliability" className="hover:text-slate-900">Engineering</a>
            <a href="#demo" className="hover:text-slate-900">Demo logins</a>
            <Link href="/docs" className="hover:text-slate-900">API docs</Link>
          </nav>
          <div className="flex items-center gap-2 whitespace-nowrap">
            {user ? (
              <Link href={homeForRole(user.role)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
                Open {user.role === "PATIENT" ? "portal" : "workspace"} <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link href="/login" className="inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
                  Sign in
                </Link>
                <Link href="/register" className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800">
                  Patient sign-up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-slate-200/70 bg-gradient-to-b from-brand-50/80 via-white to-white">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(34,163,127,0.12),transparent_55%)]" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white px-3 py-1 text-xs font-semibold text-brand-800 shadow-sm">
              <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-pulse-ring rounded-full bg-brand-500" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-brand-500" /></span>
              Full-stack healthcare operations platform
            </span>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.1] tracking-tight text-slate-900 sm:text-5xl">
              Run every branch on one calm, reliable <span className="text-brand-700">clinic operating system.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              MediFlow connects appointments, live queues, doctor schedules, diagnostics, billing and management oversight — so patients know where they stand, staff stop firefighting, and management sees the truth in real time.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a href="#demo" className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700">
                Explore the demo accounts <ArrowRight className="h-4 w-4" />
              </a>
              <Link href="/docs" className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                API documentation
              </Link>
            </div>
            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-slate-200 pt-6 text-sm">
              <div><dt className="text-slate-500">Stack</dt><dd className="mt-0.5 font-semibold text-slate-900">Next.js · PostgreSQL</dd></div>
              <div><dt className="text-slate-500">Updates</dt><dd className="mt-0.5 font-semibold text-slate-900">Real-time (SSE)</dd></div>
              <div><dt className="text-slate-500">Roles</dt><dd className="mt-0.5 font-semibold text-slate-900">6, branch-aware</dd></div>
            </dl>
          </div>

          {/* Static product preview */}
          <div className="relative mx-auto w-full max-w-md lg:max-w-none">
            <div className="absolute -inset-4 rounded-[2rem] bg-brand-200/30 blur-2xl" aria-hidden="true" />
            <div className="relative rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Live OPD queue</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">Dr. Arif Hossain · Medicine</p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/15">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live
                </span>
              </div>
              <div className="mt-4 rounded-xl bg-gradient-to-br from-brand-700 to-brand-900 p-4 text-white">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-100/80">Now serving</p>
                <div className="mt-1 flex items-end justify-between gap-3">
                  <p className="text-4xl font-semibold tracking-tight">#06</p>
                  <p className="text-right text-xs text-brand-50/85">Started 6 min ago<br />~11 min remaining</p>
                </div>
              </div>
              <ul className="mt-4 space-y-2">
                {[
                  { token: "#07", name: "Rahim Uddin", eta: "in ~11 min", you: true },
                  { token: "#08", name: "Nasrin Akter", eta: "in ~29 min", you: false },
                  { token: "#09", name: "Shahin Alam", eta: "in ~47 min", you: false },
                ].map((row) => (
                  <li key={row.token} className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm ${row.you ? "border-brand-300 bg-brand-50/70" : "border-slate-200 bg-white"}`}>
                    <span className="flex items-center gap-2.5">
                      <span className={`flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold ${row.you ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600"}`}>{row.token}</span>
                      <span className="font-medium text-slate-800">{row.name}{row.you && <span className="ml-1.5 rounded bg-brand-600/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700">You</span>}</span>
                    </span>
                    <span className="whitespace-nowrap text-xs text-slate-500">{row.eta}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5"><BellRing className="h-3.5 w-3.5" /> Updates without refreshing</span>
                <span className="font-medium text-slate-700">4 waiting · 5 completed</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Problems → solutions */}
      <section id="problems" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">What MediFlow solves</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Six operational bottlenecks, designed away.</h2>
          <p className="mt-3 text-slate-600">Instead of a pile of features, MediFlow focuses on the moments where clinics actually lose time, money and patient trust.</p>
        </div>
        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {PROBLEMS.map((item) => (
            <article key={item.title} className="card flex flex-col p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <item.icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">{item.title}</h3>
              <p className="mt-2 flex items-start gap-2 text-sm leading-relaxed text-slate-500">
                <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 rotate-180 text-slate-300" aria-hidden="true" />
                <span>{item.problem}</span>
              </p>
              <p className="mt-3 border-t border-slate-100 pt-3 text-sm leading-relaxed text-slate-700">{item.solution}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Engineering highlights */}
      <section id="reliability" className="border-y border-slate-200/70 bg-slate-50">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Built for real clinic conditions</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Depth over feature count.</h2>
              <p className="mt-3 text-slate-600">
                Busy hours mean simultaneous clicks, stale tabs, partial payments and unexpected absences. MediFlow treats those as the normal case — not the exception — and shows its work in an append-only audit trail.
              </p>
              <div className="mt-6 flex flex-wrap gap-2 text-xs font-medium text-slate-600">
                {["Next.js 15 App Router", "TypeScript", "PostgreSQL + Prisma", "Zod validation", "Server-Sent Events", "OpenAPI / Swagger", "Vitest"].map((tag) => (
                  <span key={tag} className="rounded-full border border-slate-200 bg-white px-3 py-1">{tag}</span>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {ROLES_FEATURES.map((item) => (
                <div key={item.title} className="card p-5">
                  <item.icon className="h-5 w-5 text-brand-600" aria-hidden="true" />
                  <h3 className="mt-3 text-sm font-semibold text-slate-900">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Demo accounts */}
      <section id="demo" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Try it in two clicks</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">One demo login for every role.</h2>
            <p className="mt-3 text-slate-600">
              The seeded dataset is fictional and generated relative to today — so the queues, appointments and lab orders are always live. Every account uses the password <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">{DEMO_PASSWORD}</code>.
            </p>
          </div>
          <Link href="/login" className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800">
            <KeyRound className="h-4 w-4" /> Go to sign in
          </Link>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {DEMO_ACCOUNTS.map((account) => (
            <div key={account.email} className="card flex flex-col p-5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
                  <account.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{account.role}</p>
                  <p className="truncate text-xs text-slate-500">{account.name}</p>
                </div>
              </div>
              <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-600">{account.description}</p>
              <div className="mt-4 rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-600">{account.email}</div>
              <Link href={`/login?email=${encodeURIComponent(account.email)}`} className="mt-3 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 text-sm font-medium text-brand-800 transition hover:bg-brand-100">
                Sign in as {account.role} <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ))}
        </div>
        <div className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 sm:grid-cols-3">
          <p className="flex items-start gap-2"><Users className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> Patients can also self-register — matching phone + name links an existing record instead of duplicating it.</p>
          <p className="flex items-start gap-2"><CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> Payments are simulated (cash, card, bKash, Nagad reference fields) — no real money moves.</p>
          <p className="flex items-start gap-2"><Microscope className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> All names, phone numbers, results and reports are fictional sample data.</p>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-slate-500 sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-white"><HeartPulse className="h-4 w-4" /></span>
            <span className="font-semibold text-slate-800">MediFlow</span>
            <span className="text-slate-400">· Healthcare operations platform</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/login" className="hover:text-slate-800">Sign in</Link>
            <Link href="/register" className="hover:text-slate-800">Patient sign-up</Link>
            <Link href="/docs" className="hover:text-slate-800">API docs</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
