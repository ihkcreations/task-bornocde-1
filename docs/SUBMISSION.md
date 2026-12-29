# MediFlow — Submission Write-up (for the Google Doc)

> Copy the content below into a Google Doc, replace the links in the header, and share it as “Anyone with the link can view”.
>
> - Live application: `<https://your-project.vercel.app>`
> - GitHub repository: `<https://github.com/your-username/your-repo>`
> - Demo credentials: all accounts use the password `Demo@1234` (listed in section 3)
> - API documentation: `https://your-project.vercel.app/docs` (Swagger UI) / `/api/openapi`

---

## 1. Understanding of the business challenges

The business has outgrown a manual, branch-by-branch way of working. It began as one diagnostic centre using phone calls, spreadsheets and handwritten records; it is now a multi-branch consultation and diagnostics group with dozens of doctors and thousands of patients a month. The individual complaints in the brief are symptoms of a few underlying problems:

1. **No single source of truth.** Appointments, queues, schedules, lab work, payments and patient identity live in separate, often paper or human, systems. Nobody — not the patient, not reception, not the doctor, not management — can see the current state reliably.
2. **Coordination depends on people remembering and calling.** Schedule changes, report readiness and queue movement are communicated by staff individually phoning patients; anything that changes unexpectedly (a doctor's emergency leave, a delayed report, a busy hour) turns into operational pressure and poor patient experience.
3. **Time-sensitive resources are not protected.** One doctor slot can be given to two patients, one doctor can have two patients "in the room", a patient's time is wasted by long waits, and lab work can start before payment or end without an accountable reviewer.
4. **Money and records lack control.** Fees, discounts, partial payments, dues and refunds are error-prone; simultaneous edits overwrite each other without trace; nobody can answer “who changed this and why”.
5. **Growth is constrained by duplication and opacity.** Patients re-register at other branches because records cannot be found; management gets reports only after manual compilation; there is no clean audit trail or access boundary for sensitive data.

The task is therefore not a feature checklist. It is an exercise in picking the few workflows where reliability matters most, and engineering them so they hold up when several people act at once, when something changes unexpectedly, and when an operation fails halfway.

## 2. Problems identified and prioritised

I ranked the pain points by **patient impact × operational frequency × risk to money and trust**, and deliberately did not try to cover everything.

**Priority 1 — Appointment integrity and live queue (the daily patient experience)**
- Double-booking and no-shows/long waits despite confirmed appointments.
- Patients crowding reception for serial numbers and missing turns while waiting elsewhere.
- One available doctor can serve one patient at a time; this invariant is constantly threatened by simultaneous clicks.

**Priority 2 — Schedule changes that reach the right people automatically**
- A doctor's emergency leave currently requires reception to phone every affected patient.
- Badly timed changes also risk silently dropping booked patients when a weekly schedule is edited.

**Priority 3 — Diagnostic workflow from payment to verified report**
- Patients phoning for report status; reports ready but undelivered; no visibility of sample progress; unclear who approved a report.
- Payment for diagnostics is often disconnected from sample collection.

**Priority 4 — Billing accuracy and accountability**
- Consultation fees, test charges, discounts, partial payments, dues and refunds need to reconcile; current manual process cannot.
- Concurrent edits/refunds/record changes need guard rails and an audit trail.

**Priority 5 — Shared patient identity, management visibility and patient self-service**
- One patient record across branches, duplicate prevention, a patient portal (book, track queue, read reports), dashboards for management.

**Explicitly deferred (documented as limitations/future work):** prescriptions/e-prescribing, file-based report attachments (X-ray images, ECG traces), SMS/email gateways and payment gateways (simulated instead), insurance, inpatient/bed management, multi-language UI.

## 3. Proposed solution and reasoning

**MediFlow** is a single full-stack web application (Next.js + PostgreSQL) with role-specific workspaces around one shared operational core:

- **Appointments & schedules.** Doctors have recurring weekly sessions (with slot length) and day-specific overrides (full day off or modified hours). Availability is always computed from these rules plus existing bookings, never stored as stale rows. Booking creates the appointment, its serial (token) number and the consultation invoice in one transaction.
- **Live OPD queue.** `SCHEDULED → CHECKED_IN → IN_CONSULTATION → COMPLETED` with token order. Staff and patients see the same board: who is in the room, what has finished, and — for each waiting patient — their position and an estimated time based on the doctor's real average consultation duration over the last 30 days.
- **Schedule change in one action.** Creating an override marks every appointment that no longer fits as **Needs reschedule**, notifies those patients immediately, alerts reception with a call list, and logs the change. Nothing is silently cancelled; invoices and history stay intact for rescheduling.
- **Diagnostics workflow.** `Ordered → Sample collected → Processing → Awaiting review → Released`, with reject/return and cancellation rules. Sample collection is blocked until the diagnostic invoice is paid in full. Only a pathologist can verify and release — and the person who entered the results cannot release them. Patients see only released reports, as printable documents.
- **Billing.** Every appointment and lab order auto-creates an invoice. Payments may be partial but never exceed the balance; discounts are only possible before any payment and require a reason; refunds cannot exceed net collected money; cancelling an invoice with collected money requires choosing a refund method and refunds the balance atomically. A finance page summarises billed, collected, refunded, net and outstanding amounts by period, branch and payment channel, with CSV export of invoices.
- **Shared patient record with optimistic locking.** One MRN per person for the whole organisation; duplicate phone numbers are blocked with a pointer to the existing record. Editing a patient carries the version the user loaded; if someone else saved first, the save is **rejected with a field-by-field comparison of the latest values** instead of overwriting them. Self-registration links to an existing unlinked record when full name and phone match.
- **Oversight & accountability.** A cross-branch dashboard (today's operations, branch comparison, doctors on duty, diagnostics turnaround, 7/30-day trends), staff/branch/lab-catalogue administration, and an append-only audit trail recording actor, action, summary, reason, IP and before/after values for every sensitive change.
- **Patient portal.** Sign in, see today's visit with a live queue tracker (“You are #2 in line, 1 patient ahead, estimated 10:45 AM”), book/reschedule/cancel, read released reports, view bills and receipts.

The guiding principle was **depth over breadth**: fewer workflows, but each one safe under concurrency, explicit about failure, and traceable afterwards.

## 4. Important technical and architectural decisions

| Decision | Reasoning / trade-off |
| --- | --- |
| **Next.js 15 App Router with Route Handlers as the API** (single deployable) | Simplest reliable deployment on Vercel, shared TypeScript types between UI and API, server-rendered shells with small client components. Trade-off: the backend is not a separately deployable service; business logic is kept in a framework-independent `src/server/services` + `src/server/domain` layer so it could be extracted later. |
| **PostgreSQL + Prisma, pure domain layer separated from services** | Relational constraints, transactions and partial indexes are the right tools for booking/queue/billing. Pure functions (`domain/scheduling`, `queue`, `billing`, `lab`) have no DB or framework imports and are unit-tested; services orchestrate transactions; routes are thin. |
| **Concurrency control: advisory locks + unique constraints + optimistic versions** | Each critical operation takes a transaction-scoped PostgreSQL advisory lock on its natural key (`booking:<doctor>:<date>`, `queue:<doctor>:<date>`, `invoice:<id>`, `lab:<id>`, document-number prefixes) and re-reads state inside the transaction. Partial unique indexes (`Appointment_active_slot_key`, `Appointment_single_in_consultation_key`) make double-booking and two-patients-in-room impossible even if code regresses. Version columns on patients, lab orders and invoices turn lost updates into explicit `409 VERSION_CONFLICT` responses. Trade-off: slightly more write code and contention on hot keys — negligible at clinic scale and far safer than “check then write”. |
| **Simulated payments, in-app notifications standing in for SMS/email** | The brief allows simulated third-party services; real gateways/SMS providers add cost and credentials without proving engineering skill. Notifications are written in the same transaction as the event (no orphan or missing messages). |
| **Server-Sent Events for real-time, with REST polling fallback** | Queue updates are one-way pushes; SSE is simple, works over HTTP, reconnects natively and avoids extra infrastructure. The stream re-evaluates a fingerprint every 1.5s, pushes only on change, rotates after ~50s to fit serverless limits on Vercel, and the client falls back to short polling while reconnecting. Trade-off: database polling per open stream does not scale to hundreds of concurrent boards — a `LISTEN/NOTIFY`/Redis channel is the documented next step. |
| **Public queue snapshots are token-only** | Patients and waiting-room screens see token numbers and estimates, never names, phones, MRNs or invoices; staff snapshots are authorised per role/branch. |
| **Custom session authentication** | Opaque 256-bit tokens stored only as SHA-256 hashes, httpOnly SameSite cookies, bcrypt password hashes, progressive lockout after 5 failures, revocation on password reset/deactivation. A managed identity provider was unnecessary for an internal clinic app and would complicate evaluation. Trade-off: no MFA/SSO/self-service password reset (admin-driven reset today). |
| **Access control is server-side and role + branch + ownership aware** | UI hides what a role cannot do, but every endpoint re-checks: administrators are cross-branch; staff are scoped to their branch; doctors see only their own patients/queue; patients receive 404 for records that are not theirs or not yet released, avoiding existence leaks. |
| **Validation with Zod at the boundary; errors as `{ error: { code, message, details } }`** | Stable machine codes (e.g. `SLOT_TAKEN`, `PAYMENT_REQUIRED`, `CONSULTATION_IN_PROGRESS`, `INVOICE_HAS_PAYMENTS`) let the UI show precise, actionable messages; unexpected errors never leak internals. |
| **Zod + OpenAPI 3.0 + Swagger UI at `/docs`** | Self-documenting REST surface for the evaluator; the spec is maintained alongside routes. |
| **Seed data is time-aware and fictional** | Appointments, queues, lab orders and trends are generated relative to “today” in Dhaka time so the demo is always live; deterministic PRNG keeps runs reproducible. |
| **Local database via an embedded PostgreSQL dev helper** | Zero-install local setup (`npm run db:local`) while production uses Neon PostgreSQL; the same migrations run in both places. |
| **Tailwind + small custom component library (no heavy UI kit)** | Fast, consistent, accessible-leaning UI without dependency bloat; lucide icons; SWR for fetching/caching. |

## 5. Business assumptions and trade-offs

1. **Timezone & currency.** Every branch runs on `Asia/Dhaka` (UTC+6, no DST) and bills in BDT. Date-only facts are stored as clinic calendar dates; instants as UTC.
2. **Schedules.** Doctors work recurring weekly sessions (possibly two per day) and belong to one branch. An override replaces that date's sessions entirely; one override per doctor per date, only for today or the future. Weekly-session edits that would invalidate future bookings are refused instead of silently moving patients — staff are guided to an override, which notifies patients.
3. **Booking rules.** Slots open from today to +60 days; one active appointment per slot; tokens are assigned per doctor per day in booking order and never reused; cancelled/no-show/needs-reschedule appointments free the slot. Check-in is only possible on the appointment date. Patients self-book only through a linked portal account; reception/admin can book for anyone.
4. **Queue.** Checked-in patients are served in token order; check-in time does not reorder tokens. Queue actions are limited to today. ETA uses the doctor's 30-day average consultation duration (clamped 5–90 minutes) and never estimates a patient before their own slot start.
5. **Billing policy.** Invoicing happens when the appointment is booked or the lab order is placed. **Sample collection is blocked until the diagnostic invoice is fully paid** (money is collected at reception first); consultation itself may proceed before payment, as clinics often handle emergencies. Discounts are allowed only before any payment and require a reason. Refunds reduce net collected money; cancelling an invoice with collected money refunds the balance atomically and requires a chosen refund method. `paidAmount` is tracked net of refunds; `balanceDue = total − paidAmount`.
6. **Lab policy.** Results are single text values with unit, reference range and flag (no file attachments). The entering technician cannot verify/release; a rejected report returns to processing with a mandatory reason; released reports are immutable (no amendment flow yet).
7. **Patient identity.** Phone number is the unique key for the organisation; MRNs are global. Self-registration links to an existing record only when both normalised name and phone match; otherwise the patient is directed to reception with ID (prevents record hijacking).
8. **Simulated services.** Payments are recorded without contacting a gateway (card/bKash/Nagad reference numbers are stored as text). Email/SMS are represented by the in-app notification inbox.

Trade-offs consciously accepted: poll-based SSE over a pub/sub service (simplicity vs. scale), single Next.js app instead of separate API deployment (simplicity of operations vs. independent scaling), no PDF binary generation (print-optimised HTML is simpler and sufficient), and a focused feature set instead of covering every department.

## 6. How the solution addresses the selected business challenges

| Challenge from the brief | How MediFlow addresses it | How it can be verified |
| --- | --- | --- |
| Patients struggle to find available doctors and appointments; double bookings; long waits | Live availability per doctor/date from weekly sessions + overrides; advisory-locked booking with DB unique index; tokens; check-in and queue with ETA. | Unit tests for scheduling; integration test “5 simultaneous bookings → exactly 1 succeeds”; UI booking flow. |
| Patients crowd reception for serial/waiting count/expected time; miss turns while away | Real-time queue board + patient portal tracker with position, patients ahead, now serving and estimated time; automatic “It's your turn” notification when called. | Sign in as patient while staff call the next token in another window — the portal updates without refresh. |
| Doctor schedule changes not communicated; reception phones everyone individually | One override marks affected appointments `NEEDS_RESCHEDULE`, notifies patients, alerts reception with a call list, logs the change; nothing is auto-cancelled. Weekly edits that would invalidate bookings are blocked. | Integration test §3; `/schedules` → create day off on a date with bookings. |
| Lab report status uncertainty, undelivered reports, tracking samples/approvals | Workflow with timestamps and actors at every step; worklist tabs/summary; payment gate before collection; technician submits, pathologist verifies/releases or returns; patients notified on release and can read/print reports anytime. | `/lab` across lab-tech and pathologist accounts; integration test §5. |
| Simultaneous edits overwrite data; no trace of who changed what | Optimistic locking with conflict UI showing latest values; append-only audit log with actor, reason, IP and diffs, written in the same transaction. | Integration test §2; edit a patient from two sessions; `/admin/audit`. |
| Finance: fees, discounts, partial payments, dues, refunds, accurate reports | Invoice per service, locked transactions, server-side validation of every amount, finance dashboard with reconciliation logic, CSV export. | Unit tests (billing) + integration test §6 (concurrent overpayment/refund attempts); `/invoices`. |
| Re-registration across branches | One patient registry with global MRN and unique phone; duplicate registration blocked with a link to the existing record; self-registration can link to an existing record. | Register a patient using an existing phone in `/patients`. |
| Management lacks a clear view; privacy and accountability concerns | Role-aware dashboard (operations, branches, doctors, diagnostics, trends, money); server-side RBAC, branch scoping, hashed sessions, lockout, ownership checks, audit trail. | `/dashboard`, `/admin/*`; integration tests §6–8. |

**Quality signals:** `npm test` runs 79 unit tests (scheduling, queue ETA, billing arithmetic, lab state machine, formatting/validation/RBAC helpers). `npm run test:integration` runs 124 checks against real PostgreSQL, including true concurrency scenarios (booking race, two “call next” clicks, concurrent payments and refunds, stale-version conflicts, lockout, session revocation). The API is documented with OpenAPI/Swagger at `/docs`.

## 7. Known limitations and potential future improvements

**Limitations**

- Real-time transport is SSE backed by 1.5-second database polling per open stream. This is adequate for a clinic's staff boards and patient phones, but a dedicated pub/sub (PostgreSQL `LISTEN/NOTIFY`, Redis or a managed realtime service) would be needed for very large concurrent audiences. Streams rotate every ~50 seconds to be serverless-friendly and reconnect automatically.
- Notifications are in-app only; email/SMS and payment gateways are simulated. No real PDF is generated (reports/invoices use print-optimised pages with “Print / Save PDF”).
- Lab results are single text values per test; no multi-analyte panels, image attachments, culture workflows or post-release amendments.
- ETA is a historical-average model; it does not account for case complexity, time of day or doctor-specific overrides beyond slots.
- Single timezone and currency; no multi-language interface, no 2FA/SSO, no self-service password reset (admins reset passwords and sessions are revoked).
- Automated browser E2E tests are not included in CI; verification was done through unit tests, database-backed integration tests and manual browser walkthroughs.

**Future improvements**

- Dedicated real-time channel and push/SMS notifications; waitlist with automatic slot offers when cancelled or released slots free up.
- Bulk reschedule “call mode” for reception with contact status per patient.
- Multi-analyte lab panels with age/sex-specific reference ranges, PDF generation and digitally signed reports, plus an amendment/versioning flow.
- Insurance/claims, split payments, cash-drawer reconciliation, accounting exports and printable receipts.
- Prescriptions, attachments (X-ray/ECG), e-prescription sharing.
- Playwright E2E tests in CI, Docker Compose for local setup, audit log export/retention policy, admin MFA and edge rate limiting.
