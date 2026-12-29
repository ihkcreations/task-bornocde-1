# MediFlow — Healthcare Operations Platform

A full-stack web application for a growing multi-branch healthcare & diagnostic business (consultations + laboratory), built for the **Borno Code Full Stack Developer technical assessment**.

MediFlow focuses on the operational moments where clinics lose time, money and patient trust: double-booked appointments, patients crowding reception for their serial number, doctors changing schedules at short notice, lab reports sitting undelivered, billing that never reconciles, duplicate patient records across branches, and edits that silently overwrite each other.

> **All names, phone numbers, results, reports and payments in the demo are fictional sample data.**

---

## 1. What is implemented

| Area | Highlights |
| --- | --- |
| **Appointments & schedules** | Weekly recurring sessions per doctor, day-specific overrides (day off / modified hours), live slot availability, conflict-free booking, reschedule, cancel, check-in, no-show, consultation completion with notes/diagnosis/follow-up. |
| **Live OPD queue** | Serial (token) order, check-in → call next → in consultation → completed, real-time updates over Server-Sent Events (SSE) with polling fallback, ETA computed from each doctor's historical average consultation time, token-only public view for patients. |
| **Schedule changes** | One action creates a day-off or modified-hours override; invalidated appointments become **Needs reschedule**, patients and reception get notifications, the change is written to the audit trail. Edits to weekly sessions that would silently drop booked patients are refused with an explanation. |
| **Diagnostics** | Lab test catalogue, lab orders that create their invoice in the same transaction, strict workflow `ORDERED → SAMPLE_COLLECTED → IN_PROGRESS → AWAITING_REVIEW → RELEASED` (+ reject/return, cancel), **payment gate before sample collection**, result entry per test, separation of duties (the person who enters results cannot release them), printable reports released only after pathologist verification. |
| **Billing & finance** | Automatic invoices for consultations and lab orders, partial payments, overpayment prevention, discounts (before payment only, with reason), refunds, atomic invoice cancellation with mandatory refund of collected money, invoice CSV export, finance dashboard (billed / collected / refunded / net / outstanding, payment channels, daily trend). |
| **Patients** | One organisation-wide patient registry (MRN shared across branches), duplicate-phone blocking, optimistic locking on edits with a conflict UI that shows the latest saved values instead of overwriting, portal self-registration that links to an existing record when full name + phone match. |
| **Patient portal** | Live queue tracker (position, patients ahead, estimated time, "It's your turn"), book/reschedule/cancel appointments, released reports (print / save PDF), invoices with payments & refunds. |
| **Management** | Cross-branch dashboard (today's operations, branch comparison, doctors on duty, diagnostics performance, 7/30-day trends), finance page, staff accounts, branches, lab catalogue and an append-only audit trail with before/after diffs. |
| **Security** | Six roles, branch isolation and ownership checks enforced server-side on every endpoint, hashed opaque session tokens, httpOnly SameSite cookies, progressive account lockout, session revocation, same-origin checks for mutations, security headers, generic 500 responses. |
| **Engineering** | TypeScript strict mode, Zod validation, Prisma + PostgreSQL with partial unique indexes, advisory-lock transactions, optimistic version checks, 79 unit tests, 124 database-backed integration checks, OpenAPI 3.0 + Swagger UI, seed script, audit trail. |

Screens: public landing (`/`), sign-in (`/login`), patient sign-up (`/register`), API reference (`/docs`), staff workspace (`/dashboard`, `/appointments`, `/queue`, `/patients`, `/lab`, `/invoices`, `/schedules`, `/admin/*`) and patient portal (`/portal`, `/portal/appointments`, `/portal/reports`, `/portal/invoices`).

---

## 2. Tech stack & why

| Layer | Choice | Reason |
| --- | --- | --- |
| Frontend + backend | **Next.js 15 (App Router) + React 19 + TypeScript** | One deployable unit on Vercel (and one local dev server), server-rendered shells with client components for live data; REST API lives in `src/app/api/**` Route Handlers running on Node.js. |
| Database | **PostgreSQL + Prisma 6** | Relational integrity, transactions, partial unique indexes and advisory locks are exactly what booking/queue/billing need. Prisma gives typed access and reproducible SQL migrations. |
| Validation | **Zod** | One schema per endpoint; the same rules are reflected in the client forms. |
| Styling | **Tailwind CSS 3.4 + lucide-react icons** | No UI kit dependency; small custom component set (`src/components/ui.tsx`). |
| Data fetching | **SWR** | Caching, revalidation, polling fallback for SSE and simple mutation. |
| Auth | Custom session auth (`bcryptjs`, opaque tokens hashed with SHA-256) | 100% server-controlled, no external identity provider; sessions can be revoked instantly. |
| Real-time | **Server-Sent Events** | Queue changes are one-way server→client pushes; SSE works over plain HTTP, reconnects automatically and needs no extra infrastructure. |
| API docs | **OpenAPI 3.0** (`/api/openapi`) + **Swagger UI** (`/docs`) | Interactive docs stay in sync with the routes. |
| Tests | **Vitest** (unit) + a tsx integration suite against real PostgreSQL | Pure domain logic is tested fast; concurrency and integrity rules are tested against the real database. |

---

## 3. Getting started (local development)

### Prerequisites

- Node.js **20.9+** (developed and tested on Node 26)
- npm 10+
- No local PostgreSQL installation is required — the project ships a zero-install embedded PostgreSQL helper (see below). Any PostgreSQL 14+ server (local install, Docker, Neon…) also works.

### Steps

```bash
# 1. Install dependencies
npm install

# 2. Environment variables
#    (.env is created for you in this workspace; on a fresh clone:)
cp .env.example .env
# For the embedded local database the defaults are already correct:
#   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/mediflow?schema=public"
#   APP_URL="http://localhost:3000"

# 3. Start the embedded local PostgreSQL (Terminal A — keep it open)
npm run db:local
#    First run initialises ./.pgdata (UTF-8) and creates the "mediflow" database on port 5432.

# 4. In a second terminal (Terminal B): apply migrations and seed demo data
npm run setup        # = prisma migrate deploy + tsx prisma/seed.ts

# 5. Start the app
npm run dev
# Open http://localhost:3000
```

> `npm run db:local:status` checks whether the local cluster is running and `npm run db:local:stop` stops a cluster left behind.
> The seed generates data **relative to today's date in Dhaka time** — queues, today's appointments and "upcoming" days are always live. Re-run `npm run db:seed` any time to restore a pristine demo (also recommended right before a demo or deployment).

#### Using another PostgreSQL instead of the embedded DB

Set `DATABASE_URL` in `.env` to any PostgreSQL 14+ connection string (local install, Docker, Neon, Supabase…) and run `npm run setup`. The SQL migration is standard PostgreSQL; no extensions are required.

```bash
# optional Docker example
docker run --name mediflow-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=mediflow -p 5432:5432 -d postgres:16
```

### Demo accounts

All demo accounts share the password **`Demo@1234`** (override with `SEED_DEMO_PASSWORD` before seeding if you prefer).

| Role | Email | Who | Suggested starting point |
| --- | --- | --- | --- |
| Administrator | `admin@mediflow.test` | Nusrat Jahan | `/dashboard` (all branches), `/invoices`, `/schedules`, `/admin/audit` |
| Receptionist (Uttara) | `reception.uttara@mediflow.test` | Farhana Akter | `/appointments` (book, check in), `/queue`, `/invoices` |
| Doctor (Medicine, Uttara) | `doctor.medicine@mediflow.test` | Dr. Arif Hossain | `/queue` (call next, complete), `/lab` (order tests), `/schedules` |
| Lab Technician (Uttara) | `lab.uttara@mediflow.test` | Rakib Hasan | `/lab` → collect sample, process, enter results |
| Pathologist (Uttara) | `path.uttara@mediflow.test` | Dr. Salma Khatun | `/lab` → the seeded order *Awaiting review* → verify & release |
| Patient | `patient@mediflow.test` | Rahim Uddin (PT-000001) | `/portal` (live queue tracker), `/portal/appointments`, `/portal/reports` |

Additional seeded accounts (same password, all `@mediflow.test`): `reception.dhanmondi@`, `reception.banani@`, `doctor.gynae@`, `doctor.gp@`, `doctor.cardio@`, `doctor.pedia@`, `doctor.ent@`, `lab.dhanmondi@`, `path.dhanmondi@`, `patient.fatema@`.

### A 5-minute demo script

1. **Patient portal (Rahim):** sign in as `patient@mediflow.test` → `/portal` shows today's visit with a live position in Dr. Arif's queue (token-only SSE feed). Open `/portal/reports` → two released reports with print/save-PDF.
2. **Reception:** as `reception.uttara@mediflow.test` → `/appointments`: the day list, check in a scheduled patient, book a new appointment (search patient → pick a free slot → invoice + token are created together). Try booking a slot that was just taken in a second tab → clean `SLOT_TAKEN` message.
3. **Doctor:** as `doctor.medicine@mediflow.test` → `/queue`: call the next patient, complete a consultation with notes. Watch the patient portal update without refreshing (same for two browser windows).
4. **Diagnostics:** as `lab.uttara@mediflow.test` → `/lab` (worklist summary shows ready-to-collect, awaiting-payment, in-progress). An unpaid order cannot be collected — pay it at reception (`/invoices`) and the lab worklist updates. Enter results and submit for review.
5. **Pathologist:** as `path.uttara@mediflow.test` → `/lab` → *Awaiting review* → verify & release (or return with a reason). The patient immediately receives a notification and can read the printable report.
6. **Schedule change:** as the doctor (or admin) → `/schedules` → **Create schedule change** (day off) on a date with booked patients → see how many appointments were released, then `/appointments?date=…&status=NEEDS_RESCHEDULE` for the call list. Reschedule one as the patient or reception.
7. **Admin:** as `admin@mediflow.test` → `/dashboard` (branches, doctors on duty, diagnostics, trends), `/invoices` (finance summary, export CSV), `/admin/audit` (open a diff: who changed what, before → after).

---

## 4. Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string. For serverless (Neon + Vercel) use the **pooled** connection string. |
| `APP_URL` | recommended | Public base URL, e.g. `http://localhost:3000` locally and `https://<project>.vercel.app` in production. Used for same-origin checks on mutating requests. |
| `APP_TIMEZONE` | optional | Documentation of the clinic timezone; the app currently fixes business dates to `Asia/Dhaka` (UTC+6, no DST). |
| `SEED_DEMO_PASSWORD` | optional | Password for all seeded demo accounts (default `Demo@1234`). Only read by the seed script. |

No secrets are committed: `.env` is git-ignored and `.env.example` contains local defaults only.

---

## 5. Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js dev server (`http://localhost:3000`). |
| `npm run build` / `npm start` | Production build (`prisma generate && next build`) / serve it. |
| `npm run db:local` | Start the embedded PostgreSQL on port 5432 (foreground; Ctrl+C stops it). Initialises `.pgdata` on first run. |
| `npm run db:local:stop` / `db:local:status` | Force-stop a leftover cluster / show status. |
| `npm run setup` | `prisma migrate deploy` + `tsx prisma/seed.ts` (apply migrations and seed demo data). |
| `npm run db:migrate` | Create a new migration in development (`prisma migrate dev`). |
| `npm run db:deploy` | Apply existing migrations (`prisma migrate deploy`) — used locally and before/after deploying. |
| `npm run db:seed` | Wipe and re-seed the fictional demo dataset relative to today. |
| `npm run db:reset` | Reset the database and re-run migrations + seed (`prisma migrate reset --force`). |
| `npm run db:studio` | Open Prisma Studio. |
| `npm test` | Unit tests (Vitest, 79 tests, ~2 s, no database needed). |
| `npm run test:integration` | Database-backed integration tests (124 checks) against the `DATABASE_URL` database — run `npm run db:seed` first (the suite expects seeded data and adds a little test data; re-seed afterwards for a pristine demo). |
| `npm run lint` / `npm run typecheck` | ESLint (`next lint`) / `tsc --noEmit`. |

---

## 6. Testing

```bash
npm test                 # unit tests — pure domain logic, no DB
npm run db:seed          # ensure the demo data is present (integration suite relies on it)
npm run test:integration # real PostgreSQL: concurrency, locking, RBAC, workflows
```

**Unit tests** (`tests/unit/`, Vitest):

- `scheduling.test.ts` — slot generation from weekly sessions/overrides, Dhaka-local instants, overlap detection, exact slot alignment after a schedule change, which appointments an override invalidates.
- `queue.test.ts` — token ordering, ETA around the current consultation, slot-start lower bound, running-late collapse, clamping, average-duration calculation.
- `billing.test.ts` — status derivation, zero-total invoices, rounding, payment/refund/discount validators and arithmetic.
- `lab.test.ts` — the lab state machine: payment gate (unpaid/partial/cancelled), role rules, stale-version conflicts, result completeness, four-eyes release/reject, cancellation rules.
- `format-rbac.test.ts` — Dhaka date/time/money helpers, schema validation edge cases (partial updates, overrides, payments), RBAC branch helpers.

**Integration tests** (`scripts/integration-test.ts`, real PostgreSQL via the service layer):

1. **Concurrency-safe booking** — 5 simultaneous bookings for the same slot → exactly 1 succeeds, 4 get `SLOT_TAKEN`; one active row in the DB; sequential token numbering; reschedule frees the old slot.
2. **Optimistic locking** — duplicate phone blocked; two concurrent patient edits from the same version → one succeeds, one gets `VERSION_CONFLICT` with the latest values; audit diff recorded.
3. **Schedule changes** — day-off override releases the booked appointments, notifies patients & reception, empties availability; modified hours only release out-of-window appointments; reschedule after leave; weekly session edits with upcoming bookings refused (`SCHEDULE_IN_USE`); overlap guard.
4. **Live queue** — check-in rules; two simultaneous "call next" clicks → exactly one consultation starts, the other gets `CONSULTATION_IN_PROGRESS`; completing frees the doctor; branch/doctor ownership checks; public snapshot never contains patient names.
5. **Laboratory workflow** — payment gate, partial payment still blocks, stale version conflicts, role enforcement, result completeness, four-eyes release, reject → re-submit → release, cancel rules, branch isolation.
6. **Billing** — discount rules, overpayment refused, partial → full payment, discounts locked after payment, refund limits, two simultaneous refunds/payments on the same invoice → exactly one succeeds (row locks), cancellation with mandatory refund, branch isolation & patient ownership.
7. **Dashboard / finance / CSV** — admin vs reception scope, finance reconciliation.
8. **Auth hardening** — staff creation rules, 5 wrong passwords → temporary lock, correct password refused while locked, deactivation revokes sessions, self-deactivation blocked.

> The integration suite mutates the configured database. Run it against your local development database and re-seed afterwards (`npm run db:seed`). Never point it at production.

---

## 7. API documentation

- **Swagger UI:** [`/docs`](http://localhost:3000/docs) (interactive “Try it out”; sign in first via `POST /api/auth/login` so the session cookie is sent).
- **OpenAPI 3.0 JSON:** `GET /api/openapi` (source: `src/server/openapi.ts`).
- 48 endpoints grouped by Auth, Reference, Doctors, Schedules, Patients, Appointments, Queue, Laboratory, Billing, Management, Notifications and Admin.

Conventions:

- Every error response is `{ "error": { "code": "...", "message": "...", "details"?: ... } }` with a stable machine-readable `code` (e.g. `SLOT_TAKEN`, `VERSION_CONFLICT`, `PAYMENT_REQUIRED`, `CONSULTATION_IN_PROGRESS`, `INVOICE_HAS_PAYMENTS`).
- State-changing requests go through a same-origin check in addition to SameSite cookies.
- Endpoints that mutate versioned records (patients, lab orders) require the `version`/`expectedVersion` you loaded and return `409 VERSION_CONFLICT` when someone else saved first.
- SSE endpoints: `GET /api/realtime/queue?doctorId=…&date=…&mode=staff|public` and `GET /api/realtime/notifications`.

---

## 8. Architecture overview

```
src/
├── app/
│   ├── page.tsx                 landing page (server component)
│   ├── login, register          auth screens (client forms)
│   ├── docs/                    Swagger UI page (loads /api/openapi)
│   ├── (app)/                   staff workspace (sidebar shell; routes: dashboard, appointments, queue,
│   │                            patients, lab, invoices, schedules, admin/*)
│   ├── (portal)/portal/         patient portal (overview, appointments, reports, invoices)
│   └── api/                     REST Route Handlers (Node.js runtime) — thin controllers
├── components/                  UI primitives, app/portal shells, feature components (booking, queue board,
│                                lab detail, finance, admin screens, report document, notifications bell)
├── hooks/use-live-queue.ts      SSE + SWR fallback hook
├── lib/                         shared client-safe helpers: format (Dhaka time), constants/labels, Zod schemas,
│                                DTO types, fetch client
└── server/
    ├── db.ts                    Prisma client + runTransaction
    ├── auth.ts, password.ts     sessions (hashed tokens), cookies, page guards, bcrypt
    ├── http.ts, errors.ts       route wrapper (origin check, auth, role, error mapping), AppError
    ├── access.ts                RBAC / branch scoping helpers
    ├── locks.ts                 PostgreSQL advisory locks (transaction-scoped)
    ├── numbering.ts             concurrency-safe daily document numbers (INV, LAB, SMP, RPT, RCP, RFD, MRN)
    ├── audit.ts                 append-only audit entries + diffs
    ├── domain/                  PURE business logic (no DB/Next imports): scheduling, queue, billing, lab
    ├── services/                transactional use-cases: appointments, schedules, patients, lab, billing,
    │                            doctors, accounts, notifications, dashboard
    └── openapi.ts               OpenAPI 3.0 specification
prisma/
├── schema.prisma                data model
├── migrations/                  SQL migration incl. manual partial unique indexes
└── seed.ts                      time-aware fictional demo dataset
scripts/
├── local-db.mjs                 embedded PostgreSQL helper (start/stop/status/reset)
├── integration-test.ts          DB-backed integration suite
└── load-env.ts
tests/unit/                      Vitest unit tests
docs/                            ERD, deployment guide, submission write-up
```

**Request flow:** Route Handler → `handleRoute` (origin check, session lookup, role check, uniform errors) → Zod-validated input → service → pure domain rules → Prisma transaction (advisory lock + optimistic version + audit + notification) → serialized DTO.

**Real-time flow:** `GET /api/realtime/queue` opens an SSE stream, authorises once, then re-evaluates the queue snapshot every 1.5 s inside the stream and pushes a `snapshot` event only when it changed (fingerprint ignores the timestamp). Streams rotate after ~50 s and instruct the browser to reconnect after 2 s, which keeps them compatible with serverless function limits on Vercel; while disconnected the client falls back to SWR polling. The public (`mode=public`) snapshot contains token numbers and estimates only — never names, phones, MRNs or invoices.

See [docs/ERD.md](docs/ERD.md) for the entity-relationship diagram.

---

## 9. Data integrity & concurrency (the interesting parts)

| Risk | Control |
| --- | --- |
| Two receptionists book the same doctor slot at once | Per doctor+date PostgreSQL advisory lock serialises booking/reschedule/override creation; re-check inside the lock; unique token number per doctor+date; **partial unique index** `Appointment_active_slot_key (doctorId, slotStart) WHERE status IN ('SCHEDULED','CHECKED_IN','IN_CONSULTATION','COMPLETED')` as the last line of defence. Cancelled / no-show / needs-reschedule rows release the slot automatically. |
| Two people click “Call next” simultaneously, or a doctor ends up with two patients in the room | Queue advisory lock per doctor+day, conditional `updateMany` (`status = CHECKED_IN`), explicit refusal while a consultation is open, and **partial unique index** `Appointment_single_in_consultation_key (doctorId, appointmentDate) WHERE status = 'IN_CONSULTATION'`. |
| Lost updates when two staff edit the same patient or lab order | Optimistic locking: `Patient.version`, `LabOrder.version`, `Invoice.version`; stale saves return `409 VERSION_CONFLICT` with the latest data (the patient edit dialog shows a field-by-field comparison and a reload action). |
| Overpayment / over-refunding / double refunds | Payment, refund, discount and cancellation operations run under an advisory lock on the invoice, recompute `paidAmount`/`status` inside the transaction, and validate against the freshly read balance. Integration tests fire two simultaneous payments/refunds to prove only one succeeds. |
| Schedule change silently dropping patients | The override creation counts affected appointments inside the same lock used for booking, flips them to `NEEDS_RESCHEDULE`, writes audit entries and notifications in the same transaction. Weekly session edits/deletes that would invalidate upcoming bookings are refused (`SCHEDULE_IN_USE`) with examples, directing staff to an override instead. |
| Lab work happening before payment, or technicians approving their own results | Payment gate inside the `COLLECT_SAMPLE` transition (`invoice.status = PAID` and balance 0); the pure state machine blocks `RELEASE`/`REJECT` when `actor.id === order.submittedById`, independently of roles. |
| Duplicate invoice/payment/report numbers | `nextDailyNumber()` takes an advisory lock per prefix + day and returns `MAX+1`-style padded numbers (`INV-YYYYMMDD-0001`, `LAB-…`, `SMP-…`, `RPT-…`, `RCP-…`, `RFD-…`), all inside the same transaction as the insert. |
| Partial failures | Multi-row effects are grouped in a single Prisma transaction: booking + invoice + audit + notification; lab order + invoice; cancel invoice + refund (+ cancel unpaid lab order); override + affected appointments + notifications. A failure rolls everything back — no orphaned state. |
| Who changed what and why | Every sensitive mutation appends an `AuditLog` row **using the same transaction client**: actor snapshot, role, branch, entity, action, human summary, optional reason, before/after `diff`, IP address. Exposed read-only at `/admin/audit`. |

---

## 10. Security

- **Sessions:** random 256-bit opaque tokens; only SHA-256 hashes are stored; `mediflow_session` cookie is `httpOnly`, `SameSite=Lax`, `Secure` in production, 7-day expiry; expired sessions are rejected and cleaned up lazily.
- **Passwords:** bcrypt (cost 10), policy ≥ 8 chars with a letter and a number; failed logins increment a counter, 5 failures lock the account for 15 minutes, wrong credentials return generic messages, unknown emails perform a dummy bcrypt compare to reduce timing leaks. Password reset and deactivation revoke every session of that user.
- **Authorisation:** every API route declares allowed roles and services re-check ownership/branch (`assertBranchAccess`, actor-scoped queries). Patients can only ever read their own appointments, invoices and **released** reports (others return 404, not 403, to avoid leaking existence). Public queue snapshots are token-only.
- **Input validation:** Zod schemas reject unknown shapes, enforce lengths, phone/email formats, money precision, date ranges; Prisma parameterises queries (raw SQL is limited to internal constants and tagged parameters).
- **CSRF / origin:** SameSite cookies plus an `Origin`/`Host` check on every POST/PATCH/PUT/DELETE; JSON-only bodies.
- **Headers:** `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader: false`.
- **Errors:** unexpected exceptions are logged server-side and returned as a generic 500; Prisma errors are mapped to safe codes.
- **Secrets:** `.env` is git-ignored; nothing sensitive is logged or returned in DTOs (password hashes, session hashes never leave the server).

---

## 11. Business assumptions (made explicit)

1. **Timezone:** every branch operates in `Asia/Dhaka` (UTC+6, no DST). Calendar dates are stored as `YYYY-MM-DD` clinic dates; instants as UTC timestamps. All branches share clinic hours logic.
2. **Schedules:** doctors hold recurring weekly sessions (multiple per day allowed) and may have day-specific overrides that replace the whole day. A doctor belongs to one branch; an override can only be created for today or a future date; one override per doctor per date.
3. **Booking:** horizon today … +60 days; each slot holds one active appointment; tokens (serials) are assigned per doctor per day in booking order and never reused; patients may self-book only through their linked portal account; reception can book for any patient.
4. **Check-in:** only on the appointment date (the server refuses other days); check-in order does not change token order; a doctor serves checked-in patients in token order.
5. **Queue:** queue actions apply to today only; a doctor can have at most one patient in consultation; reception can call the next patient on a doctor's behalf, but only the owning doctor (or an admin) can complete a consultation.
6. **ETA:** based on the doctor's average completed consultation duration over the last 30 days (clamped 5–90 min), falling back to the schedule slot length; each next patient is estimated after the previous one but never before their own slot start.
7. **Cancellation:** allowed from `SCHEDULED`, `CHECKED_IN` and `NEEDS_RESCHEDULE`; an unpaid invoice is cancelled automatically; paid money is refunded from the invoice by reception/finance (not automatically on appointment cancellation).
8. **Billing:** one invoice per appointment and one per lab order; invoicing happens at booking/order time; **sample collection requires the diagnostic invoice to be fully paid** (payments are collected at reception, before visiting the lab); consultation may proceed before payment; discounts only before any payment, with a reason; refunds cannot exceed net collected money; cancelling an invoice with collected money requires choosing a refund method and refunds the remaining balance atomically. `paidAmount` is net of refunds, `balanceDue = total − paidAmount`.
9. **Lab workflow:** laboratory technicians collect samples, process tests and submit results; only pathologists verify/release or return reports; the submitter cannot release the same report; rejected reports return to `IN_PROGRESS` with a reason; results are stored as text + unit + reference range + flag (no file uploads); released reports are immutable.
10. **Patients:** one record per phone number for the whole organisation; MRNs are global and sequential; self-registration links to an existing unlinked record only when the normalised full name and phone both match (otherwise the patient is asked to visit reception with ID).
11. **Access:** administrators are cross-branch; receptionists, doctors, lab technicians and pathologists are scoped to their branch; patients are scoped to their own record.
12. **Simulated integrations:** payments are recorded directly (no gateway; card/bKash/Nagad reference fields are free text); notifications are delivered to the in-app inbox, which stands in for email/SMS; no real patient data is used.

---

## 12. Known limitations & future improvements

**Limitations**

- Real-time uses SSE backed by short-interval database polling (~1.5 s) per open stream; fine for clinic-scale concurrency, but at hundreds of simultaneous streams a dedicated pub/sub (e.g. Postgres `LISTEN/NOTIFY`, Redis, Ably) would be more efficient. Streams rotate every ~50 s (serverless-friendly) and the client reconnects automatically.
- Email/SMS and payment gateways are simulated (in-app inbox + recorded payments); no PDF binary is generated server-side — reports and invoices are print-optimised pages (“Print / Save PDF” in the browser).
- Lab results are single text values per test (no multi-analyte panels, culture worksheets or image attachments); report amendments after release are not supported (only pre-release rejection).
- Wait-time estimates use a simple historical average, not a time-of-day model; holidays/overrides beyond the seeded schedule are managed per date.
- No automated end-to-end browser tests in CI (verified manually; unit + integration suites cover domain logic, API service layer, concurrency and RBAC). `next lint` is used (deprecated in Next 16 in favour of the ESLint CLI).
- Single-clinic timezone (`Asia/Dhaka`) and single currency (BDT); no multi-language UI.
- No refresh-token rotation or 2FA; account recovery is admin-driven (password reset by an administrator).

**Future improvements**

- Dedicated real-time channel (Postgres `LISTEN/NOTIFY` or Redis) and push notifications / SMS gateway integration.
- Waitlist & automatic slot offers when a `NEEDS_RESCHEDULE` or cancelled slot frees up; bulk reschedule call mode for reception.
- Multi-analyte lab panels, reference ranges per age/sex, PDF report generation and digital signatures; amendment workflow with versioned reports.
- Insurance/claim handling, split payments, daily cash-drawer reconciliation and downloadable accounting exports (currently invoice CSV).
- Consultation prescriptions, attachments (X-ray/ECG images) and e-prescription printing.
- Audit log export/retention policy, admin MFA, configurable session policy, rate limiting at the edge in addition to DB lockout.
- Playwright E2E tests in CI, Docker Compose for one-command local setup, GitHub Actions pipeline.

---

## 13. Deployment

Step-by-step instructions for **Vercel + Neon PostgreSQL** are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). In short: push the repository to GitHub, create a Neon database, set `DATABASE_URL` and `APP_URL` in Vercel, run `npm run db:deploy` and `npm run db:seed` once against the Neon database from your machine, then deploy. The build command is already `prisma generate && next build`.

## 14. Submission write-up

The written explanation required by the task (understanding, prioritised problems, reasoning, decisions, assumptions/trade-offs, how challenges are addressed, limitations & future work) is in [docs/SUBMISSION.md](docs/SUBMISSION.md) — ready to be copied into the Google Doc.

## 15. Documentation index

- [docs/SUBMISSION.md](docs/SUBMISSION.md) — the Google Doc write-up
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — local setup recap + Vercel & Neon deployment steps
- [docs/ERD.md](docs/ERD.md) — entity-relationship diagram and integrity constraints
- `README.md` (this file) — overview, setup, tests, architecture, assumptions
- `/docs` (runtime) — Swagger UI for the REST API

---

*MediFlow is a technical assessment submission. Every patient, doctor, result and payment in the demo data is fictional.*
