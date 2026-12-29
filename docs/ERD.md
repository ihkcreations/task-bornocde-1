# MediFlow — Database Schema & ERD

PostgreSQL database managed with Prisma (`prisma/schema.prisma`, migration `prisma/migrations/20261229010942_init`).

- **Calendar dates** that describe a clinic day (`appointmentDate`, override `date`, `dateOfBirth`, `followUpDate`) are stored as ISO `YYYY-MM-DD` strings in clinic time (`Asia/Dhaka`). This avoids timezone drift for date-only business facts.
- **Instants** (`slotStart`, `slotEnd`, timestamps) are UTC `timestamp(3)` values; slots are built from Dhaka wall-clock times (`+06:00`).
- **Money** is `NUMERIC(12,2)` / `NUMERIC(10,2)` (BDT).
- Additional **partial unique indexes** (not expressible in Prisma schema) are added at the end of the migration SQL and described below.

---

## 1. Entity-relationship diagram

```mermaid
erDiagram
    Branch ||--o{ User : "employs (staff branch)"
    Branch ||--o{ Patient : "registers (registrationBranch)"
    Branch ||--o{ DoctorSchedule : "hosts"
    Branch ||--o{ ScheduleOverride : "applies at"
    Branch ||--o{ Appointment : "serves"
    Branch ||--o{ LabOrder : "processes"
    Branch ||--o{ Invoice : "bills"
    Branch ||--o{ AuditLog : "scopes"

    User ||--o{ Session : "has"
    User |o--|| DoctorProfile : "profile (doctors)"
    User |o--|| Patient : "portal account (patients)"
    User ||--o{ Notification : "receives"
    User ||--o{ AuditLog : "acts (actor)"
    User ||--o{ Payment : "receives (receivedBy)"
    User ||--o{ Refund : "issues (refundedBy)"
    User ||--o{ Appointment : "books (bookedBy) / cancels (cancelledBy)"
    User ||--o{ LabOrder : "creates / collects / submits / reviews"
    User ||--o{ LabOrderItem : "enters results (enteredBy)"
    User ||--o{ ScheduleOverride : "creates"
    User ||--o{ Invoice : "creates / cancels"
    User ||--o{ Patient : "registers (createdBy)"

    DoctorProfile ||--o{ DoctorSchedule : "weekly sessions"
    DoctorProfile ||--o{ ScheduleOverride : "day-specific changes"
    DoctorProfile ||--o{ Appointment : "consults"
    DoctorProfile ||--o{ LabOrder : "refers"

    Patient ||--o{ Appointment : "books"
    Patient ||--o{ LabOrder : "undergoes"
    Patient ||--o{ Invoice : "is billed"

    Appointment ||--o| Invoice : "consultation invoice"
    Appointment ||--o{ LabOrder : "visit orders"

    LabTest ||--o{ LabOrderItem : "catalogue entry"
    LabOrder ||--|{ LabOrderItem : "contains (snapshot + result)"
    LabOrder ||--o| Invoice : "diagnostic invoice"

    Invoice ||--|{ InvoiceItem : "line items"
    Invoice ||--o{ Payment : "payments"
    Invoice ||--o{ Refund : "refunds"
```

Mermaid source is above — it renders on GitHub, VS Code and most Markdown viewers. A plain-text relationship list follows for tools without Mermaid support.

---

## 2. Tables

### Organisation & access

| Table | Purpose | Key fields / constraints |
| --- | --- | --- |
| `Branch` | Clinic branch | `code` unique (e.g. `UTTARA`), name, address, phone, email, `isActive`. |
| `User` | Every login (staff and patients) | `email` unique, `passwordHash` (bcrypt), `role` (`ADMIN`, `RECEPTIONIST`, `DOCTOR`, `LAB_TECHNICIAN`, `PATHOLOGIST`, `PATIENT`), `branchId` nullable (null for admin/patient), `isActive`, `failedLoginAttempts`, `lockedUntil`, `lastLoginAt`. Index `(branchId, role)`. |
| `Session` | Server-side sessions | `tokenHash` unique (SHA-256 of the opaque cookie value), `userId`, `expiresAt`, IP / user agent. Cascade delete with the user. |
| `Notification` | In-app inbox (also stands in for simulated email/SMS) | `userId`, `type`, `title`, `body`, `link`, `readAt`. Index `(userId, readAt)`. |
| `AuditLog` | Append-only accountability trail | `actorId` (SetNull), actor snapshot (`actorName`, `actorRole`), `branchId`, `entityType`, `entityId`, `action`, `summary`, `diff` (JSON before/after), `reason`, `ipAddress`, `createdAt`. No update/delete paths exist in the app. |

### Patients & doctors

| Table | Purpose | Key fields / constraints |
| --- | --- | --- |
| `Patient` | Organisation-wide patient record | `mrn` unique (`PT-000001`), `userId` unique nullable (portal link), `phone` **unique** (prevents cross-branch duplicates), `fullName`, `gender`, `dateOfBirth`, `bloodGroup`, `address`, emergency contact, `allergies`, `registrationBranchId`, `createdById`, **`version`** (optimistic locking). |
| `DoctorProfile` | Doctor-specific data | `userId` unique, `specialization`, `qualifications`, `consultationFee`, `bio`, `isAcceptingAppointments`. |
| `DoctorSchedule` | Recurring weekly availability session | `doctorId`, `branchId`, `dayOfWeek` (0=Sun…6=Sat), `startTime`/`endTime` (`HH:mm`), `slotMinutes`, `isActive`. Unique `(doctorId, dayOfWeek, startTime)`; overlap prevention is enforced in the service layer. |
| `ScheduleOverride` | One-off change for a date (replaces the weekly sessions of that day) | `doctorId`, `branchId`, `date`, `type` (`DAY_OFF` / `MODIFIED_HOURS`), `startTime`, `endTime`, `slotMinutes`, `reason`, `createdById`. Unique `(doctorId, date)`. |

### Appointments & queue

| Table | Purpose | Key fields / constraints |
| --- | --- | --- |
| `Appointment` | Booking + live queue state | `appointmentDate`, `slotStart`, `slotEnd`, `tokenNumber`, `status`, `patientId`, `doctorId`, `branchId`, `chiefComplaint`, `bookedById`, lifecycle timestamps (`checkedInAt`, `consultationStartedAt`, `completedAt`, `cancelledAt`, `cancelledById`, `cancellationReason`), `needsRescheduleReason`, consultation outcome (`consultationNotes`, `diagnosis`, `followUpDate`), `version`. Unique `(doctorId, appointmentDate, tokenNumber)`. Indexes `(doctorId, appointmentDate, status)`, `(patientId)`, `(branchId, appointmentDate)`, `(appointmentDate, status)`. |

`status` values: `SCHEDULED → CHECKED_IN → IN_CONSULTATION → COMPLETED`, plus `CANCELLED`, `NO_SHOW`, `NEEDS_RESCHEDULE` (set when a schedule change invalidates the slot; the patient can reschedule to any free slot).

### Laboratory

| Table | Purpose | Key fields / constraints |
| --- | --- | --- |
| `LabTest` | Test catalogue | `code` unique, `name`, `category`, `sampleType`, `price`, `turnaroundHours`, `unit`, `referenceRange`, `isActive`. |
| `LabOrder` | Diagnostic order + workflow + report metadata | `orderNumber` unique, `patientId`, `branchId`, `doctorId` (referring, nullable), `appointmentId` (nullable), `createdById`, `status`, `notes`, `sampleBarcode` unique, `reportCode` unique, lifecycle timestamps & actors (`collectedAt/ById`, `processingStartedAt`, `submittedAt/ById`, `reviewedAt/ById`, `releasedAt`), `rejectionReason`, `reviewNote`, `version`. Indexes `(branchId, status)`, `(patientId)`, `(status)`, `(createdAt)`. |
| `LabOrderItem` | One test in an order: snapshot + entered result | `labOrderId`, `labTestId`, snapshots `testCode`, `testName`, `price`; result `resultValue`, `resultUnit`, `referenceRange`, `flag` (`NORMAL/LOW/HIGH/CRITICAL`), `enteredById`, `enteredAt`. Unique `(labOrderId, labTestId)`. |

`status` values: `ORDERED → SAMPLE_COLLECTED → IN_PROGRESS → AWAITING_REVIEW → RELEASED`; `REJECT` moves `AWAITING_REVIEW → IN_PROGRESS` (with reason); `CANCEL` is only possible from `ORDERED`.

### Billing

| Table | Purpose | Key fields / constraints |
| --- | --- | --- |
| `Invoice` | One per appointment (consultation) or lab order (diagnostics) | `invoiceNumber` unique, `patientId`, `branchId`, `appointmentId` unique nullable, `labOrderId` unique nullable, `status`, `subtotal`, `discountAmount`, `discountReason`, `total`, **`paidAmount`** (net of refunds), **`refundedAmount`** (cumulative), `cancellationReason`, `cancelledAt`, `cancelledById`, `createdById`, `version`. Indexes `(branchId, status)`, `(patientId)`, `(status)`, `(createdAt)`. |
| `InvoiceItem` | Line item with a price snapshot | `invoiceId`, `description`, `sourceType` (`CONSULTATION`/`LAB_TEST`/`OTHER`), `quantity`, `unitPrice`, `lineTotal`. |
| `Payment` | Money received | `receiptNumber` unique (`RCP-YYYYMMDD-0001`), `invoiceId`, `amount`, `method` (`CASH`/`CARD`/`BKASH`/`NAGAD`), `reference`, `note`, `receivedById`, `paidAt`. |
| `Refund` | Money paid back | `refundNumber` unique (`RFD-…`), `invoiceId`, `amount`, `reason`, `method`, `refundedById`, `refundedAt`. |

**Invoice arithmetic** (enforced in `src/server/domain/billing.ts` and inside locked transactions):

```
total       = subtotal − discountAmount
balanceDue  = max(0, total − paidAmount)
status      = CANCELLED                      if cancelled
              PAID                           if paidAmount ≥ total   (also a fully discounted, zero-total invoice)
              PARTIALLY_PAID                 if paidAmount > 0
              UNPAID                         otherwise
paidAmount  += payment amount      (payment cannot exceed balanceDue)
paidAmount  −= refund amount       (refund cannot exceed paidAmount)
refundedAmount += refund amount
```

---

## 3. Database-level integrity beyond Prisma

Added manually in the migration SQL:

```sql
-- One active appointment per doctor slot. Cancelled, no-show and
-- needs-reschedule appointments release the slot; all other statuses hold it.
CREATE UNIQUE INDEX "Appointment_active_slot_key"
  ON "Appointment" ("doctorId", "slotStart")
  WHERE "status" IN ('SCHEDULED', 'CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED');

-- A doctor can have at most one patient in consultation at a time on a given day.
CREATE UNIQUE INDEX "Appointment_single_in_consultation_key"
  ON "Appointment" ("doctorId", "appointmentDate")
  WHERE "status" = 'IN_CONSULTATION';
```

What the database guarantees even if application code were bypassed:

- Two active appointments can never occupy the same doctor + slot start time (double-booking is impossible; the API still returns a friendly `SLOT_TAKEN`).
- A doctor can never be “in consultation” with two patients on the same day.
- Token numbers are unique per doctor per day (`UNIQUE (doctorId, appointmentDate, tokenNumber)`).
- Patient phone numbers and MRNs are unique; invoice / lab order / sample barcode / report / receipt / refund numbers are unique.
- An invoice cannot belong to two appointments or two lab orders (`appointmentId` / `labOrderId` unique).
- A lab order cannot contain the same test twice (`UNIQUE (labOrderId, labTestId)`).
- Foreign keys prevent deleting referenced records; user sessions, notifications and lab items cascade with their parent where appropriate.

What application transactions + advisory locks guarantee on top (see README §9): consistent token/document numbering, re-checked slot availability, single in-room patient, overpayment/over-refund prevention, composite effects (booking + invoice, cancellation + refund, override + released appointments) committing or rolling back atomically, and audit entries written in the same transaction as the change they describe.

---

## 4. Entity list (quick reference)

`Branch`, `User`, `Session`, `Notification`, `AuditLog`, `Patient`, `DoctorProfile`, `DoctorSchedule`, `ScheduleOverride`, `Appointment`, `LabTest`, `LabOrder`, `LabOrderItem`, `Invoice`, `InvoiceItem`, `Payment`, `Refund` — 17 tables, 10 PostgreSQL enums (`Role`, `Gender`, `AppointmentStatus`, `OverrideType`, `LabOrderStatus`, `ResultFlag`, `InvoiceStatus`, `PaymentMethod`, `NotificationType`, `InvoiceItemSource`).
