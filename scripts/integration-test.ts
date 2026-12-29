/* eslint-disable no-console */
// Database-backed integration tests for MediFlow.
//
//   npm run test:integration
//
// Runs against the PostgreSQL database configured in .env and EXPECTS THE DEMO
// SEED TO BE PRESENT (`npm run db:seed`). It exercises the real service layer
// (transactions, advisory locks, unique constraints, optimistic locking, RBAC)
// and adds a small amount of test data. Re-run `npm run db:seed` afterwards to
// restore a pristine demo dataset.

import "./load-env";
import { prisma } from "../src/server/db";
import { AppError } from "../src/server/errors";
import * as patients from "../src/server/services/patients";
import * as appointments from "../src/server/services/appointments";
import * as schedules from "../src/server/services/schedules";
import * as lab from "../src/server/services/lab";
import * as billing from "../src/server/services/billing";
import * as accounts from "../src/server/services/accounts";
import * as dashboard from "../src/server/services/dashboard";
import { addDays, dayOfWeek, dhakaInstant, formatDate, formatMoney, todayDhaka, weekdayName } from "../src/lib/format";
import type { Role } from "../src/lib/constants";
import type { Actor } from "../src/server/types";

// ---------------------------------------------------------------------------
// Tiny test harness
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const failures: string[] = [];
let currentSection = "";

function section(title: string) {
  currentSection = title;
  console.log(`\n▸ ${title}`);
}

function check(condition: unknown, message: string) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    failures.push(`${currentSection} — ${message}`);
    console.log(`  ✗ ${message}`);
  }
}

async function expectAppError(promise: Promise<unknown> | (() => Promise<unknown>), code: string, label: string, messageMatch?: RegExp) {
  try {
    await (typeof promise === "function" ? promise() : promise);
  } catch (error) {
    if (error instanceof AppError && error.code === code) {
      if (messageMatch && !messageMatch.test(error.message)) {
        check(false, `${label} (expected message ${messageMatch} but got: ${error.message})`);
      } else {
        check(true, `${label} → ${code}`);
      }
      return error;
    }
    check(false, `${label} (expected ${code}, got ${error instanceof AppError ? error.code : String(error)})`);
    return null;
  }
  check(false, `${label} (expected ${code}, but call succeeded)`);
  return null;
}

// ---------------------------------------------------------------------------
// Actors
// ---------------------------------------------------------------------------
async function actorFor(email: string): Promise<Actor> {
  const user = await prisma.user.findUnique({
    where: { email },
    include: { doctorProfile: { select: { id: true } }, patient: { select: { id: true } } },
  });
  if (!user) throw new Error(`Missing seeded user ${email}. Run "npm run db:seed" first.`);
  return {
    id: user.id,
    role: user.role as Role,
    fullName: user.fullName,
    branchId: user.branchId,
    doctorId: user.doctorProfile?.id ?? null,
    patientId: user.patient?.id ?? null,
  };
}

function pathologistAs(actor: Actor): Actor {
  return { ...actor, role: "PATHOLOGIST" };
}

async function freshOrder(actor: Actor, id: string) {
  return lab.getLabOrder(actor, id);
}

function firstFreeSlot(slots: { startTime: string; available: boolean }[]): string {
  const slot = slots.find((s) => s.available);
  if (!slot) throw new Error("No available slot found for test.");
  return slot.startTime;
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------
async function main() {
  const startedAt = Date.now();
  const today = todayDhaka();
  const unique = String(Date.now()).slice(-7);
  const testPhone = `0199${unique}`;

  // Verify the seed exists before doing anything else.
  const seeded = await prisma.user.findUnique({ where: { email: "admin@mediflow.test" } });
  if (!seeded) {
    console.error('Database is not seeded. Run "npm run db:seed" and start PostgreSQL first.');
    process.exit(1);
  }

  const admin = await actorFor("admin@mediflow.test");
  const receptionUttara = await actorFor("reception.uttara@mediflow.test");
  const receptionDhanmondi = await actorFor("reception.dhanmondi@mediflow.test");
  const receptionBanani = await actorFor("reception.banani@mediflow.test");
  const doctorArif = await actorFor("doctor.medicine@mediflow.test");
  const doctorFarzana = await actorFor("doctor.gynae@mediflow.test");
  const doctorRezaul = await actorFor("doctor.ent@mediflow.test");
  const labTech = await actorFor("lab.uttara@mediflow.test");
  const labTechDhanmondi = await actorFor("lab.dhanmondi@mediflow.test");
  const pathologist = await actorFor("path.uttara@mediflow.test");
  const patientRahim = await actorFor("patient@mediflow.test");
  const patientFatema = await actorFor("patient.fatema@mediflow.test");

  console.log(`MediFlow integration tests — clinic date ${formatDate(today, "long")}`);

  // =========================================================================
  section("1. Concurrency-safe booking (advisory lock + unique slot index)");
  // =========================================================================
  const dateA = addDays(today, 30);
  await prisma.scheduleOverride.deleteMany({ where: { doctorId: "doc_arif", date: dateA } });
  const availA = await appointments.getAvailability("doc_arif", dateA);
  const freeA = availA.slots.filter((s) => s.available);
  check(freeA.length >= 3, `doctor has free slots 30 days ahead (${freeA.length} free on ${formatDate(dateA)})`);
  const slot0 = freeA[0];
  const slot1 = freeA[1];
  const slot2 = freeA[2];

  const contenders = ["pat_hasib", "pat_shahin", "pat_ruma", "pat_nasrin", "pat_mizanur"];
  const race = await Promise.allSettled(
    contenders.map((patientId, i) =>
      appointments.bookAppointment(receptionUttara, { doctorId: "doc_arif", date: dateA, startTime: slot0.startTime, patientId, chiefComplaint: `concurrency contender ${i + 1}` }),
    ),
  );
  const winners = race.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof appointments.bookAppointment>>>[];
  const losers = race.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  check(winners.length === 1, `exactly one of 5 simultaneous bookings for ${slot0.startTime} succeeds (got ${winners.length})`);
  check(losers.length === 4 && losers.every((l) => l.reason instanceof AppError && l.reason.code === "SLOT_TAKEN"), `the other 4 fail cleanly with SLOT_TAKEN (${losers.map((l) => (l.reason instanceof AppError ? l.reason.code : "?")).join(", ")})`);
  const winner = winners[0]?.value;
  check(winner?.tokenNumber === 1, `first booking of the day gets token #1 (got #${winner?.tokenNumber})`);
  const dbSlotCount = await prisma.appointment.count({
    where: { doctorId: "doc_arif", appointmentDate: dateA, slotStart: dhakaInstant(dateA, slot0.startTime), status: { in: ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED"] } },
  });
  check(dbSlotCount === 1, "only one active appointment exists for the contested slot");

  // Sequential booking for Rahim (portal-linked) → invoice created.
  const rahimBooking = await appointments.bookAppointment(receptionUttara, { doctorId: "doc_arif", date: dateA, startTime: slot1.startTime, patientId: "pat_rahim", chiefComplaint: "Integration test booking" });
  check(rahimBooking.tokenNumber === 2, `next booking gets token #2 (got #${rahimBooking.tokenNumber})`);
  check(rahimBooking.invoice?.status === "UNPAID" && rahimBooking.invoice.total === 800, `consultation invoice created automatically (${rahimBooking.invoice?.invoiceNumber} · ${formatMoney(rahimBooking.invoice?.total ?? 0)} · ${rahimBooking.invoice?.status})`);
  await expectAppError(appointments.bookAppointment(receptionUttara, { doctorId: "doc_arif", date: dateA, startTime: slot1.startTime, patientId: "pat_ruma" }), "SLOT_TAKEN", "booking an already taken slot is rejected");
  await expectAppError(appointments.bookAppointment(receptionUttara, { doctorId: "doc_arif", date: addDays(today, -1), startTime: "09:00", patientId: "pat_ruma" }), "PAST_DATE", "booking in the past is rejected");
  await expectAppError(appointments.bookAppointment(receptionUttara, { doctorId: "doc_arif", date: addDays(today, 61), startTime: "09:00", patientId: "pat_ruma" }), "TOO_FAR", "booking beyond 60 days is rejected");
  await expectAppError(appointments.bookAppointment(receptionUttara, { doctorId: "doc_arif", date: dateA, startTime: "08:10", patientId: "pat_ruma" }), "SLOT_UNAVAILABLE", "booking an off-grid time is rejected");

  // Reschedule semantics.
  const moved = await appointments.rescheduleAppointment(receptionUttara, rahimBooking.id, { date: dateA, startTime: slot2.startTime, reason: "Integration test move" });
  check(new Date(moved.slotStart).toISOString() === dhakaInstant(dateA, slot2.startTime).toISOString() && moved.tokenNumber === 2 && moved.status === "SCHEDULED", "reschedule keeps the token on the same day and moves the slot");
  const availAfterMove = await appointments.getAvailability("doc_arif", dateA);
  check(availAfterMove.slots.find((s) => s.startTime === slot1.startTime)?.available === true, "the old slot becomes bookable again after rescheduling");
  check(availAfterMove.slots.find((s) => s.startTime === slot2.startTime)?.available === false, "the new slot is marked as taken");
  await expectAppError(appointments.rescheduleAppointment(receptionUttara, rahimBooking.id, { date: dateA, startTime: slot0.startTime }), "SLOT_TAKEN", "rescheduling into an occupied slot is rejected");
  await expectAppError(appointments.rescheduleAppointment(patientRahim, winner!.id, { date: dateA, startTime: slot1.startTime }), "NOT_FOUND", "a patient cannot reschedule someone else's appointment");
  await expectAppError(appointments.rescheduleAppointment(receptionUttara, rahimBooking.id, { date: dateA, startTime: slot2.startTime }), "SAME_SLOT", "rescheduling to the same slot is rejected");

  const notificationsForRahim = await prisma.notification.count({ where: { userId: patientRahim.id, type: "APPOINTMENT_BOOKED" } });
  check(notificationsForRahim > 0, "booking and rescheduling create in-app notifications for the patient");

  // =========================================================================
  section("2. Shared patient registry & optimistic locking");
  // =========================================================================
  await expectAppError(patients.createPatient(receptionUttara, { fullName: "Duplicate Phone", phone: "01711000007", gender: "MALE", dateOfBirth: "1990-01-01" }), "PHONE_TAKEN", "registering an existing phone number is rejected (no duplicate records)");

  const created = await patients.createPatient(receptionUttara, {
    fullName: "Integration Test Patient",
    phone: testPhone,
    email: null,
    gender: "MALE",
    dateOfBirth: "1990-01-01",
    bloodGroup: "B+",
    address: "Initial address",
    emergencyContactName: null,
    emergencyContactPhone: undefined,
    allergies: null,
    branchId: null,
  });
  check(Boolean(created.id) && created.version === 1, `new patient created with MRN ${created.mrn} (v1)`);
  const updated1 = await patients.updatePatient(receptionUttara, created.id, { address: "Address A", expectedVersion: 1 });
  check(updated1.version === 2 && updated1.address === "Address A", "update with the current version succeeds and bumps the version");

  const [u1, u2] = await Promise.allSettled([
    patients.updatePatient(receptionUttara, created.id, { address: "Address B", expectedVersion: 2 }),
    patients.updatePatient(admin, created.id, { address: "Address C", expectedVersion: 2 }),
  ]);
  const okCount = [u1, u2].filter((r) => r.status === "fulfilled").length;
  const conflicted = [u1, u2].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  check(okCount === 1, "two concurrent edits from the same version → exactly one succeeds");
  const conflictError = conflicted?.reason instanceof AppError ? (conflicted.reason as AppError) : null;
  check(conflictError?.code === "VERSION_CONFLICT", `the stale save fails with VERSION_CONFLICT (${conflictError?.code})`);
  const latest = (conflictError?.details as { latest?: { address?: string }; currentVersion?: number } | undefined)?.latest;
  check(conflictError?.details !== undefined && (latest?.address === "Address A" || latest?.address === "Address B" || latest?.address === "Address C"), "the conflict response carries the latest saved values");
  const conflictAudit = await prisma.auditLog.findFirst({ where: { entityType: "Patient", entityId: created.id, action: "UPDATE" }, orderBy: { createdAt: "desc" } });
  check(Boolean(conflictAudit?.diff), "patient edits are recorded in the audit trail with a before/after diff");

  const currentPatient = await patients.getPatient(receptionUttara, created.id);
  await expectAppError(patients.updatePatient(receptionUttara, created.id, { phone: "01311000006", expectedVersion: currentPatient.version }), "PHONE_TAKEN", "changing to another patient's phone number is rejected");
  await expectAppError(patients.getPatient(patientRahim, created.id), "NOT_FOUND", "a patient cannot open another patient's record");

  // =========================================================================
  section("3. Doctor schedule changes & affected appointments");
  // =========================================================================
  const dateB = addDays(today, 25);
  const dateB2 = addDays(today, 26);
  await prisma.scheduleOverride.deleteMany({ where: { doctorId: "doc_rezaul", date: { in: [dateB, dateB2] } } });
  const availB = await appointments.getAvailability("doc_rezaul", dateB);
  const freeB = availB.slots.filter((s) => s.available);
  check(freeB.length >= 3, `Dr. Rezaul has free slots on ${formatDate(dateB)} (${freeB.length})`);
  const b1 = await appointments.bookAppointment(receptionBanani, { doctorId: "doc_rezaul", date: dateB, startTime: freeB[0].startTime, patientId: "pat_rahim" });
  const b2 = await appointments.bookAppointment(receptionBanani, { doctorId: "doc_rezaul", date: dateB, startTime: freeB[1].startTime, patientId: "pat_fatema" });
  const b3 = await appointments.bookAppointment(receptionBanani, { doctorId: "doc_rezaul", date: dateB, startTime: freeB[2].startTime, patientId: "pat_hasib" });

  const override = await schedules.createScheduleOverride(doctorRezaul, { doctorId: "doc_rezaul", date: dateB, type: "DAY_OFF", startTime: null, endTime: null, slotMinutes: null, reason: "Integration test — emergency leave" });
  check(override.affectedCount === 3, `day-off override affects the 3 booked appointments (${override.affectedCount})`);
  check(override.affectedAppointments.length === 3, "the response lists every affected appointment for the call list");
  const affectedRows = await prisma.appointment.findMany({ where: { id: { in: [b1.id, b2.id, b3.id] } } });
  check(affectedRows.every((a) => a.status === "NEEDS_RESCHEDULE" && a.needsRescheduleReason?.includes("Doctor unavailable")), "affected appointments are marked NEEDS_RESCHEDULE with a reason");
  const availAfterOverride = await appointments.getAvailability("doc_rezaul", dateB);
  check(availAfterOverride.slots.length === 0 && availAfterOverride.override?.type === "DAY_OFF", "availability on the leave day is empty and exposes the override");
  const rahimScheduleNotif = await prisma.notification.findFirst({ where: { userId: patientRahim.id, type: "SCHEDULE_CHANGED" }, orderBy: { createdAt: "desc" } });
  check(Boolean(rahimScheduleNotif?.link === "/portal/appointments"), "affected patients are notified automatically");
  const receptionNotif = await prisma.notification.findFirst({ where: { userId: receptionBanani.id, type: "SCHEDULE_CHANGED" }, orderBy: { createdAt: "desc" } });
  check(Boolean(receptionNotif), "reception receives a reschedule call-list notification");
  await expectAppError(schedules.createScheduleOverride(admin, { doctorId: "doc_rezaul", date: dateB, type: "DAY_OFF", startTime: null, endTime: null, slotMinutes: null, reason: "Second change" }), "OVERRIDE_EXISTS", "a second change for the same date is rejected");
  await expectAppError(schedules.createScheduleOverride(admin, { doctorId: "doc_rezaul", date: addDays(today, -1), type: "DAY_OFF", startTime: null, endTime: null, slotMinutes: null, reason: "Past change" }), "PAST_DATE", "schedule changes in the past are rejected");
  await expectAppError(schedules.createScheduleOverride(doctorArif, { doctorId: "doc_rezaul", date: dateB2, type: "DAY_OFF", startTime: null, endTime: null, slotMinutes: null, reason: "Not my schedule" }), "FORBIDDEN", "a doctor cannot change another doctor's schedule");

  // Modified-hours override: unaffected appointments stay put, only out-of-window ones are released.
  const availB2 = await appointments.getAvailability("doc_rezaul", dateB2);
  const freeB2 = availB2.slots.filter((s) => s.available);
  const early = await appointments.bookAppointment(receptionBanani, { doctorId: "doc_rezaul", date: dateB2, startTime: freeB2[0].startTime, patientId: "pat_tanjila" });
  const lateTime = freeB2[freeB2.length - 1].startTime;
  const late = await appointments.bookAppointment(receptionBanani, { doctorId: "doc_rezaul", date: dateB2, startTime: lateTime, patientId: "pat_hasib" });
  const modified = await schedules.createScheduleOverride(admin, { doctorId: "doc_rezaul", date: dateB2, type: "MODIFIED_HOURS", startTime: freeB2[0].startTime, endTime: "18:00", slotMinutes: 20, reason: "Integration test — short clinic" });
  check(modified.affectedCount === 1 && modified.affectedAppointments[0].id === late.id, `modified hours only release the out-of-window appointment (${modified.affectedCount} affected)`);
  const earlyAfter = await prisma.appointment.findUnique({ where: { id: early.id } });
  check(earlyAfter?.status === "SCHEDULED", "appointments that still fit the new hours are untouched");

  // Reschedule the released appointment to the next day.
  const availB3 = await appointments.getAvailability("doc_rezaul", addDays(today, 27));
  const nextDaySlot = firstFreeSlot(availB3.slots);
  const rescheduled = await appointments.rescheduleAppointment(patientRahim, b1.id, { date: addDays(today, 27), startTime: nextDaySlot, reason: "Doctor on leave" });
  check(rescheduled.status === "SCHEDULED" && rescheduled.appointmentDate === addDays(today, 27) && rescheduled.tokenNumber >= 1, "a patient can reschedule a NEEDS_RESCHEDULE appointment to a new day");
  await expectAppError(appointments.cancelAppointment(patientFatema, b2.id, { reason: "Integration test cancel" }).then(() => appointments.cancelAppointment(patientFatema, b2.id, { reason: "again" })), "INVALID_STATUS", "an already cancelled appointment cannot be cancelled again");

  // Removing tomorrow's override on dateB frees the day again.
  await schedules.deleteScheduleOverride(doctorRezaul, override.override.id);
  const availRestored = await appointments.getAvailability("doc_rezaul", dateB);
  check(availRestored.slots.length > 0 && availRestored.override === null, "removing the override restores the regular weekly slots");

  // Weekly schedule edits that would invalidate future bookings are refused.
  const tomorrow = addDays(today, 1);
  const farzanaSchedule = await prisma.doctorSchedule.findFirst({ where: { doctorId: "doc_farzana", dayOfWeek: dayOfWeek(tomorrow), isActive: true } });
  check(Boolean(farzanaSchedule), "found a weekly session for the protection test");
  await expectAppError(schedules.updateSchedule(admin, farzanaSchedule!.id, { isActive: false }), "SCHEDULE_IN_USE", "deactivating a weekly session with upcoming bookings is refused");
  await expectAppError(schedules.deleteSchedule(admin, farzanaSchedule!.id), "SCHEDULE_IN_USE", "deleting a weekly session with upcoming bookings is refused");

  // Overlap guard + create/delete a clean session on Dr. Rezaul (08:00–09:00 is outside his 16:00–20:00 clinic).
  await expectAppError(schedules.createSchedule(admin, { doctorId: "doc_rezaul", dayOfWeek: 1, startTime: "17:00", endTime: "18:00", slotMinutes: 20 }), "SCHEDULE_OVERLAP", "overlapping weekly session is rejected");
  const existingMorning = await prisma.doctorSchedule.findUnique({ where: { doctorId_dayOfWeek_startTime: { doctorId: "doc_rezaul", dayOfWeek: 1, startTime: "08:00" } } }).catch(() => null);
  if (!existingMorning) {
    const extra = await schedules.createSchedule(admin, { doctorId: "doc_rezaul", dayOfWeek: 1, startTime: "08:00", endTime: "09:00", slotMinutes: 20 });
    check(extra.startTime === "08:00" && extra.slotMinutes === 20, "non-overlapping session can be added");
    await schedules.deleteSchedule(admin, extra.id);
    check(true, "session without bookings can be deleted");
  }

  // =========================================================================
  section("4. Live queue: check-in, call-next, complete (today)");
  // =========================================================================
  const farzanaId = doctorFarzana.doctorId!;
  let queue = await appointments.getStaffQueue(receptionUttara, { doctorId: farzanaId, date: today });
  // Normalise any in-progress consultation left over from a previous run.
  if (queue.current) {
    await appointments.completeConsultation(doctorFarzana, queue.current.id, { consultationNotes: "Completed by integration test setup.", diagnosis: null, followUpDate: null }).catch(() => null);
    queue = await appointments.getStaffQueue(receptionUttara, { doctorId: farzanaId, date: today });
  }
  check(queue.current === null, "queue normalised: no consultation in progress");
  const todayList = await appointments.listAppointments(admin, { date: today, doctorId: farzanaId });
  const scheduledToday = todayList.items.filter((a) => a.status === "SCHEDULED");
  const checkedInToday = todayList.items.filter((a) => a.status === "CHECKED_IN");
  let needed = 2 - checkedInToday.length;
  for (const appt of scheduledToday) {
    if (needed <= 0) break;
    if (appt.branch.id !== "br_uttara") continue;
    await appointments.checkInAppointment(receptionUttara, appt.id);
    needed -= 1;
  }
  queue = await appointments.getStaffQueue(receptionUttara, { doctorId: farzanaId, date: today });
  check(queue.waiting.length >= 2, `at least two patients are checked in and waiting (${queue.waiting.length})`);

  const raceCall = await Promise.allSettled([
    appointments.callNextPatient(receptionUttara, { doctorId: farzanaId, date: today }),
    appointments.callNextPatient(receptionUttara, { doctorId: farzanaId, date: today }),
  ]);
  const callWins = raceCall.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof appointments.callNextPatient>>>[];
  const callLosses = raceCall.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  check(callWins.length === 1 && callLosses.length === 1, "two simultaneous 'call next' clicks produce exactly one consultation start");
  check(callLosses[0]?.reason instanceof AppError && (callLosses[0].reason as AppError).code === "CONSULTATION_IN_PROGRESS", "the second click is refused with CONSULTATION_IN_PROGRESS");
  const started = callWins[0]!.value;
  check(started.tokenNumber === queue.waiting[0].tokenNumber, `the lowest checked-in token is called first (token #${started.tokenNumber})`);

  await expectAppError(appointments.callNextPatient(receptionUttara, { doctorId: farzanaId, date: today }), "CONSULTATION_IN_PROGRESS", "calling next while someone is still in the room is refused");
  await expectAppError(appointments.callNextPatient(doctorArif, { doctorId: farzanaId, date: today }), "FORBIDDEN", "a doctor cannot call patients from another doctor's queue");
  await expectAppError(appointments.callNextPatient(receptionUttara, { doctorId: farzanaId, date: addDays(today, 1) }), "NOT_TODAY", "queue actions are limited to today");
  await expectAppError(appointments.completeConsultation(doctorArif, started.id, { consultationNotes: "Not mine", diagnosis: null, followUpDate: null }), "FORBIDDEN", "a doctor cannot complete another doctor's consultation");

  // Live snapshot reflects the started consultation.
  const liveQueue = await appointments.getStaffQueue(receptionUttara, { doctorId: farzanaId, date: today });
  check(liveQueue.current?.id === started.id && liveQueue.waiting.every((w) => w.estimatedStart && w.position >= 1), "live queue shows the current patient and ETA for the waiting list");
  const publicQueue = await appointments.getPublicQueue(patientRahim, { doctorId: farzanaId, date: today });
  const publicSerialized = JSON.stringify(publicQueue);
  check(publicQueue.current?.tokenNumber === started.tokenNumber, "public queue shows the current token number");
  check(liveQueue.waiting.length === 0 || !("patient" in (publicQueue.waiting[0] as unknown as Record<string, unknown>)), "public queue snapshot never exposes patient names or MRNs");

  await appointments.completeConsultation(doctorFarzana, started.id, { consultationNotes: "Integration test consultation — resolved.", diagnosis: "Healthy", followUpDate: null });
  const completedRow = await prisma.appointment.findUnique({ where: { id: started.id } });
  check(completedRow?.status === "COMPLETED" && Boolean(completedRow?.completedAt), "consultation completes and timestamps are stored");
  // After completion the doctor can call the next checked-in patient (or is told nobody is waiting).
  const second = await appointments.callNextPatient(receptionUttara, { doctorId: farzanaId, date: today }).catch((e) => e as AppError);
  check(second instanceof AppError ? second.code === "NO_PATIENT_WAITING" : second.tokenNumber > started.tokenNumber, "after completion the queue advances to the next token (or reports no one waiting)");
  if (!(second instanceof AppError)) {
    await appointments.completeConsultation(doctorFarzana, second.id, { consultationNotes: "Integration test — second patient completed.", diagnosis: null, followUpDate: null }).catch(() => null);
  }

  // Check-in rules.
  const farFutureCheckIn = (await prisma.appointment.findFirst({ where: { appointmentDate: { gt: today }, status: "SCHEDULED", branchId: "br_uttara" }, select: { id: true } }))!;
  await expectAppError(appointments.checkInAppointment(receptionUttara, farFutureCheckIn.id), "NOT_TODAY", "check-in is refused before the appointment day");
  await expectAppError(appointments.checkInAppointment(patientRahim, completedRow!.id), "FORBIDDEN", "patients cannot check themselves in through the reception endpoint");

  // =========================================================================
  section("5. Laboratory workflow: payment gate, version lock, four-eyes release");
  // =========================================================================
  const labOrder = await lab.createLabOrder(doctorArif, { patientId: created.id, labTestIds: ["test_fbs", "test_hba1c"], appointmentId: null, branchId: null, notes: "Integration test order" });
  check(labOrder.status === "ORDERED" && labOrder.invoice?.status === "UNPAID" && labOrder.invoice?.total === 1000, `lab order + unpaid invoice created together (${labOrder.orderNumber} · ${formatMoney(labOrder.invoice?.total ?? 0)})`);
  const labInvoiceId = labOrder.invoice!.id;

  await expectAppError(lab.transitionLabOrder(labTech, labOrder.id, { action: "COLLECT_SAMPLE", version: labOrder.version }), "PAYMENT_REQUIRED", "sample collection is blocked while the invoice is unpaid", /outstanding/i);
  await billing.recordPayment(receptionUttara, labInvoiceId, { amount: 400, method: "CASH", reference: undefined, note: null });
  await expectAppError(lab.transitionLabOrder(labTech, labOrder.id, { action: "COLLECT_SAMPLE", version: labOrder.version }), "PAYMENT_REQUIRED", "partial payment still blocks sample collection", /outstanding/i);
  await billing.recordPayment(receptionUttara, labInvoiceId, { amount: 600, method: "BKASH", reference: "TRX123", note: null });
  await expectAppError(billing.recordPayment(receptionUttara, labInvoiceId, { amount: 1, method: "CASH", reference: undefined, note: null }), "INVALID_PAYMENT", "paying a settled invoice is refused");

  const staleCollect = await expectAppError(lab.transitionLabOrder(labTech, labOrder.id, { action: "COLLECT_SAMPLE", version: labOrder.version - 1 }), "VERSION_CONFLICT", "a stale order version is refused even by the right role");
  void staleCollect;
  const collected = await lab.transitionLabOrder(labTech, labOrder.id, { action: "COLLECT_SAMPLE", version: labOrder.version });
  check(collected.status === "SAMPLE_COLLECTED" && Boolean(collected.sampleBarcode), `sample collected with a generated barcode (${collected.sampleBarcode})`);
  await expectAppError(lab.transitionLabOrder(doctorArif, labOrder.id, { action: "START_PROCESSING", version: collected.version }), "FORBIDDEN", "only lab technicians can process samples");
  const processing = await lab.transitionLabOrder(labTech, labOrder.id, { action: "START_PROCESSING", version: collected.version });
  check(processing.status === "IN_PROGRESS", "processing started");

  await expectAppError(lab.transitionLabOrder(pathologist, labOrder.id, { action: "SUBMIT_RESULTS", version: processing.version, results: [] }), "FORBIDDEN", "pathologists cannot enter results");
  await expectAppError(lab.transitionLabOrder(labTech, labOrder.id, { action: "SUBMIT_RESULTS", version: processing.version, results: [{ itemId: processing.items[0].id, resultValue: "5.4" }] }), "RESULTS_INCOMPLETE", "submitting with a missing result is refused");
  const results = processing.items.map((item) => ({ itemId: item.id, resultValue: item.testCode === "FBS" ? "5.4" : "5.8", resultUnit: item.resultUnit, referenceRange: item.referenceRange ?? undefined, flag: item.testCode === "FBS" ? ("NORMAL" as const) : ("HIGH" as const) }));
  const submitted = await lab.transitionLabOrder(labTech, labOrder.id, { action: "SUBMIT_RESULTS", version: processing.version, results });
  check(submitted.status === "AWAITING_REVIEW" && submitted.items.every((i) => i.resultValue && i.flag), "results entered and submitted for pathologist review");

  await expectAppError(lab.transitionLabOrder(doctorArif, labOrder.id, { action: "RELEASE", version: submitted.version }), "FORBIDDEN", "only a pathologist can release a report");
  await expectAppError(lab.transitionLabOrder(pathologist, labOrder.id, { action: "RELEASE", version: submitted.version - 1 }), "VERSION_CONFLICT", "release with a stale version is refused");
  const releasedResult = await lab.transitionLabOrder(pathologist, labOrder.id, { action: "RELEASE", version: submitted.version, reviewNote: "Verified against sample label." });
  check(releasedResult.status === "RELEASED" && Boolean(releasedResult.reportCode), `report released by the pathologist with code ${releasedResult.reportCode}`);
  const released = await freshOrder(admin, labOrder.id);
  check(released.status === "RELEASED" && released.invoice?.status === "PAID" && released.invoice.balanceDue === 0, "released report is persisted and its diagnostic invoice is fully paid");
  await expectAppError(lab.transitionLabOrder(pathologist, labOrder.id, { action: "RELEASE", version: released.version }), "INVALID_TRANSITION", "an already released report cannot be released again");
  await expectAppError(lab.getLabOrder(patientRahim, labOrder.id), "NOT_FOUND", "another patient cannot open this report");

  // Four-eyes: same user id as the submitter, with a pathologist role, may not release.
  const order2 = await lab.createLabOrder(doctorArif, { patientId: created.id, labTestIds: ["test_rbs"], appointmentId: null, branchId: null, notes: null });
  await billing.recordPayment(receptionUttara, order2.invoice!.id, { amount: order2.invoice!.total, method: "CASH", reference: undefined, note: null });
  const o2a = await lab.transitionLabOrder(labTech, order2.id, { action: "COLLECT_SAMPLE", version: order2.version });
  const o2b = await lab.transitionLabOrder(labTech, order2.id, { action: "START_PROCESSING", version: o2a.version });
  const o2c = await lab.transitionLabOrder(labTech, order2.id, { action: "SUBMIT_RESULTS", version: o2b.version, results: [{ itemId: o2b.items[0].id, resultValue: "5.1", flag: "NORMAL" }] });
  await expectAppError(lab.transitionLabOrder(pathologistAs(labTech), order2.id, { action: "RELEASE", version: o2c.version, reviewNote: null, rejectionReason: null, reason: null }), "FORBIDDEN", "the person who entered results cannot release them (separation of duties)", /cannot also verify/i);
  // Pathologist rejects → back to IN_PROGRESS with reason, then lab re-submits and pathologist releases.
  await expectAppError(lab.transitionLabOrder(pathologist, order2.id, { action: "REJECT", version: o2c.version, rejectionReason: "" }), "REASON_REQUIRED", "returning a report without a reason is refused");
  const rejected = await lab.transitionLabOrder(pathologist, order2.id, { action: "REJECT", version: o2c.version, rejectionReason: "Re-check the sample label." });
  check(rejected.status === "IN_PROGRESS" && rejected.rejectionReason === "Re-check the sample label.", "a pathologist can return the report to the lab with a reason");
  const resubmitted = await lab.transitionLabOrder(labTech, order2.id, { action: "SUBMIT_RESULTS", version: rejected.version, results: [{ itemId: rejected.items[0].id, resultValue: "5.2", flag: "NORMAL" }] });
  const released2 = await lab.transitionLabOrder(pathologist, order2.id, { action: "RELEASE", version: resubmitted.version, reviewNote: "Verified after correction." });
  check(released2.status === "RELEASED", "re-submitted results can be verified and released");

  // Cancellation rules.
  const order3 = await lab.createLabOrder(receptionUttara, { patientId: created.id, labTestIds: ["test_tsh"], appointmentId: null, branchId: null, notes: null });
  const cancelled3 = await lab.transitionLabOrder(receptionUttara, order3.id, { action: "CANCEL", version: order3.version, reason: "Ordered by mistake" });
  const inv3 = await prisma.invoice.findUnique({ where: { id: order3.invoice!.id } });
  check(cancelled3.status === "CANCELLED" && inv3?.status === "CANCELLED", "cancelling an unpaid order cancels its invoice too");
  const order4 = await lab.createLabOrder(receptionUttara, { patientId: created.id, labTestIds: ["test_crp"], appointmentId: null, branchId: null, notes: null });
  await billing.recordPayment(receptionUttara, order4.invoice!.id, { amount: 500, method: "CARD", reference: "POS-1", note: null });
  await expectAppError(lab.transitionLabOrder(receptionUttara, order4.id, { action: "CANCEL", version: order4.version, reason: "No longer needed" }), "INVOICE_HAS_PAYMENTS", "a paid order cannot be cancelled before refunding the invoice");
  await expectAppError(lab.getLabOrder(labTechDhanmondi, order4.id), "FORBIDDEN", "lab staff are isolated to their own branch");

  // =========================================================================
  section("6. Billing: discounts, payments, refunds, cancellation, locking");
  // =========================================================================
  const invId = rahimBooking.invoice!.id;
  await expectAppError(billing.applyDiscountToInvoice(receptionUttara, invId, { discountAmount: 100, reason: null }), "INVALID_DISCOUNT", "discount without a reason is refused");
  await expectAppError(billing.applyDiscountToInvoice(receptionUttara, invId, { discountAmount: 900, reason: "Too much" }), "INVALID_DISCOUNT", "discount above the subtotal is refused");
  const discounted = await billing.applyDiscountToInvoice(receptionUttara, invId, { discountAmount: 200, reason: "Management-approved concession" });
  check(discounted.total === 600 && discounted.discountAmount === 200 && discounted.balanceDue === 600, "discount recalculates total and balance (800 − 200 = 600)");
  await expectAppError(billing.recordPayment(receptionUttara, invId, { amount: 650, method: "CASH", reference: undefined, note: null }), "INVALID_PAYMENT", "overpayment is refused");
  const part = await billing.recordPayment(receptionUttara, invId, { amount: 250, method: "CASH", reference: undefined, note: null });
  check(part.status === "PARTIALLY_PAID" && part.paidAmount === 250 && part.balanceDue === 350, "partial payment is recorded and balance tracked");
  await expectAppError(billing.applyDiscountToInvoice(receptionUttara, invId, { discountAmount: 50, reason: "Late discount" }), "INVALID_DISCOUNT", "discounts are locked once a payment exists");
  const paid = await billing.recordPayment(receptionUttara, invId, { amount: 350, method: "BKASH", reference: "TRX999", note: null });
  check(paid.status === "PAID" && paid.balanceDue === 0 && paid.payments.length === 2, "remaining balance settles the invoice automatically");
  await expectAppError(billing.recordPayment(receptionUttara, invId, { amount: 1, method: "CASH", reference: undefined, note: null }), "INVALID_PAYMENT", "a settled invoice refuses further payments");

  const refunded = await billing.recordRefund(receptionUttara, invId, { amount: 100, reason: "Goodwill adjustment", method: "CASH" });
  check(refunded.paidAmount === 500 && refunded.refundedAmount === 100 && refunded.status === "PARTIALLY_PAID", "partial refund reduces net collected and re-opens the balance");
  await expectAppError(billing.recordRefund(receptionUttara, invId, { amount: 600, reason: "Too much", method: "CASH" }), "INVALID_REFUND", "refund above the net collected amount is refused");

  const [r1, r2] = await Promise.allSettled([
    billing.recordRefund(receptionUttara, invId, { amount: 400, reason: "Concurrent refund A", method: "CASH" }),
    billing.recordRefund(receptionUttara, invId, { amount: 400, reason: "Concurrent refund B", method: "CASH" }),
  ]);
  const refundWins = [r1, r2].filter((r) => r.status === "fulfilled").length;
  const refundFail = [r1, r2].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  check(refundWins === 1 && refundFail?.reason instanceof AppError && refundFail.reason.code === "INVALID_REFUND", "two simultaneous 400 refunds on a 500 balance → one succeeds, one is refused");

  await expectAppError(billing.cancelInvoice(receptionUttara, invId, { reason: "Service not delivered", refundMethod: null }), "REFUND_METHOD_REQUIRED", "cancelling an invoice with collected money requires a refund method");
  const cancelledInv = await billing.cancelInvoice(receptionUttara, invId, { reason: "Service not delivered", refundMethod: "CASH" });
  check(cancelledInv.status === "CANCELLED" && cancelledInv.paidAmount === 0 && cancelledInv.refunds.length === 3, "cancelling refunds the remaining balance atomically and keeps the refund history");
  await expectAppError(billing.recordPayment(receptionUttara, invId, { amount: 10, method: "CASH", reference: undefined, note: null }), "INVOICE_CANCELLED", "a cancelled invoice cannot accept payments");
  await expectAppError(billing.cancelInvoice(receptionUttara, invId, { reason: "Again", refundMethod: null }), "ALREADY_CANCELLED", "an invoice cannot be cancelled twice");

  // Concurrent overpayment race on a fresh invoice (winner's booking, 800 unpaid).
  const raceInvoiceId = winner!.invoice!.id;
  const [p1, p2] = await Promise.allSettled([
    billing.recordPayment(receptionUttara, raceInvoiceId, { amount: 500, method: "CASH", reference: undefined, note: null }),
    billing.recordPayment(receptionUttara, raceInvoiceId, { amount: 500, method: "NAGAD", reference: "NG1", note: null }),
  ]);
  const payWins = [p1, p2].filter((r) => r.status === "fulfilled").length;
  const payFail = [p1, p2].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  check(payWins === 1 && payFail?.reason instanceof AppError && payFail.reason.code === "INVALID_PAYMENT", "two simultaneous 500 payments on an 800 invoice → one succeeds, the other is refused as overpayment");
  const raceInvRow = await prisma.invoice.findUnique({ where: { id: raceInvoiceId } });
  check(Number(raceInvRow?.paidAmount) === 500 && raceInvRow?.status === "PARTIALLY_PAID", "invoice ends partially paid with exactly one payment applied");

  // Branch isolation.
  const dhanmondiInvoice = await prisma.invoice.findFirst({ where: { branchId: "br_dhanmondi" }, select: { id: true } });
  await expectAppError(billing.getInvoice(receptionUttara, dhanmondiInvoice!.id), "FORBIDDEN", "reception cannot view another branch's invoice");
  const ownInvoice = await billing.getInvoice(patientRahim, invId);
  check(ownInvoice.invoiceNumber === rahimBooking.invoice!.invoiceNumber, "a patient can read their own invoice");
  await expectAppError(billing.getInvoice(patientRahim, dhanmondiInvoice!.id), "NOT_FOUND", "a patient cannot read someone else's invoice even with a valid id");
  await expectAppError(accounts.listStaff(receptionUttara), "FORBIDDEN", "non-admin staff cannot list staff accounts");

  // =========================================================================
  section("7. Dashboard, finance summary & reports");
  // =========================================================================
  const dashAll = await dashboard.getDashboard(admin, { rangeDays: 7 });
  check(dashAll.branches.length === 3 && dashAll.trend.length === 7 && dashAll.todayStats.total > 0, `admin dashboard aggregates all 3 branches over 7 days (${dashAll.todayStats.total} appointments today)`);
  const dashBranch = await dashboard.getDashboard(receptionUttara, { rangeDays: 30 });
  check(dashBranch.branches.length === 1 && dashBranch.branches[0].id === "br_uttara" && dashBranch.trend.length === 30, "reception dashboard is scoped to its own branch");
  await expectAppError(dashboard.getDashboard(patientRahim), "FORBIDDEN", "patients cannot access the management dashboard");
  const finance = await billing.getFinanceSummary(admin, {});
  check(finance.totals.billed > 0 && finance.daily.length === 30 && finance.byMethod.length === 4, `finance summary reconciles (billed ${formatMoney(finance.totals.billed)}, net collected ${formatMoney(finance.totals.netCollected)})`);
  const csv = await billing.exportInvoicesCsv(admin, { from: finance.range.from, to: finance.range.to });
  check(csv.startsWith("Invoice Number,Created (Dhaka),Patient") && csv.split("\r\n").length > 10, "invoice CSV export renders a header and rows");

  // =========================================================================
  section("8. Authentication hardening & staff management");
  // =========================================================================
  const lockEmail = `lock.${unique}@mediflow.test`;
  const newStaff = await accounts.createStaff(admin, { fullName: "Lockout Test", email: lockEmail, phone: undefined, role: "RECEPTIONIST", branchId: "br_uttara", password: "LockTest123", specialization: undefined, qualifications: undefined, consultationFee: undefined });
  check(newStaff?.role === "RECEPTIONIST" && newStaff.isActive, `admin creates a staff account (${lockEmail})`);
  await expectAppError(accounts.createStaff(admin, { fullName: "Duplicate Email", email: lockEmail, phone: undefined, role: "RECEPTIONIST", branchId: "br_uttara", password: "LockTest123", specialization: undefined, qualifications: undefined, consultationFee: undefined }), "EMAIL_TAKEN", "duplicate staff email is rejected");
  await expectAppError(accounts.createStaff(receptionUttara, { fullName: "No Rights", email: `other.${unique}@mediflow.test`, phone: undefined, role: "DOCTOR", branchId: "br_uttara", password: "LockTest123", specialization: "General Physician", qualifications: "MBBS", consultationFee: 500 }), "FORBIDDEN", "reception cannot create staff accounts");

  const wrongCodes: string[] = [];
  for (let i = 0; i < 5; i++) {
    const err = await accounts.loginWithPassword({ email: lockEmail, password: "WrongPass1" }).catch((e) => e as AppError);
    wrongCodes.push(err instanceof AppError ? err.code : "OK?");
  }
  check(wrongCodes.slice(0, 4).every((c) => c === "UNAUTHENTICATED") && wrongCodes[4] === "ACCOUNT_LOCKED", `five wrong passwords lock the account (${wrongCodes.join(", ")})`);
  const lockedCorrect = await accounts.loginWithPassword({ email: lockEmail, password: "LockTest123" }).catch((e) => e as AppError);
  check(lockedCorrect instanceof AppError && lockedCorrect.code === "ACCOUNT_LOCKED", "even the correct password is refused while the account is locked");
  const lockedRow = await prisma.user.findUnique({ where: { email: lockEmail } });
  check(Boolean(lockedRow?.lockedUntil && lockedRow.lockedUntil.getTime() > Date.now()), "a lockout expiry is stored on the user record");

  // Reactivate/reset password flow: clearing the lock and deactivating revokes sessions.
  await prisma.user.update({ where: { email: lockEmail }, data: { lockedUntil: null, failedLoginAttempts: 0 } });
  const session = await prisma.session.create({ data: { tokenHash: `test-${unique}`, userId: newStaff!.id, expiresAt: new Date(Date.now() + 3600_000) } });
  await accounts.updateStaff(admin, newStaff!.id, { fullName: undefined, phone: undefined, branchId: undefined, isActive: false, password: undefined });
  const sessionAfter = await prisma.session.findUnique({ where: { id: session.id } });
  check(sessionAfter === null, "deactivating a staff account revokes all of its sessions");
  await expectAppError(accounts.loginWithPassword({ email: lockEmail, password: "LockTest123" }), "FORBIDDEN", "a deactivated account cannot sign in");
  await expectAppError(accounts.updateStaff(admin, admin.id, { isActive: false }), "SELF_DEACTIVATION", "an admin cannot deactivate their own account");
  await accounts.updateStaff(admin, newStaff!.id, { isActive: true });
  const reactivated = await accounts.loginWithPassword({ email: lockEmail, password: "LockTest123" });
  check(reactivated.role === "RECEPTIONIST" && reactivated.branchId === "br_uttara", "reactivated staff can sign in and receive their role/branch");

  // =========================================================================
  // Summary
  // =========================================================================
  console.log(`\n${"─".repeat(60)}`);
  console.log(`Integration tests finished in ${((Date.now() - startedAt) / 1000).toFixed(1)}s — ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  ✗ ${f}`);
  } else {
    console.log("All integration checks passed. Tip: run `npm run db:seed` to restore pristine demo data.");
  }
  console.log(`${"─".repeat(60)}\n`);
  process.exitCode = failed > 0 ? 1 : 0;
}

main()
  .catch((error) => {
    console.error("\nIntegration test run crashed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
