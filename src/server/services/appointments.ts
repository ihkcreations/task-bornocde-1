import type { Prisma } from "@prisma/client";
import { prisma, runTransaction } from "../db";
import { AppError } from "../errors";
import { acquireLock, acquireLocks } from "../locks";
import { nextInvoiceNumber } from "../numbering";
import { buildDiff, recordAudit } from "../audit";
import { assertBranchAccess, assertRole } from "../access";
import { notifyUsers } from "./notifications";
import { loadDoctorDayPlan, overrideToSpec } from "./schedules";
import { round2, serializeInvoiceSummary, toNum } from "./serializers";
import { generateSlots } from "../domain/scheduling";
import { averageConsultationMinutes, computeQueue } from "../domain/queue";
import { computeInvoiceStatus } from "../domain/billing";
import {
  addDays,
  dhakaInstant,
  formatDate,
  formatMoney,
  formatTime,
  isValidDateString,
  isValidTimeString,
  todayDhaka,
} from "@/lib/format";
import {
  APPOINTMENT_STATUS_LABELS,
  type AppointmentStatus,
  type OverrideType,
} from "@/lib/constants";
import type { Actor } from "../types";
import type { z } from "zod";
import type {
  bookAppointmentSchema,
  cancelAppointmentSchema,
  completeAppointmentSchema,
  rescheduleAppointmentSchema,
} from "@/lib/schemas";

type BookInput = z.infer<typeof bookAppointmentSchema>;
type RescheduleInput = z.infer<typeof rescheduleAppointmentSchema>;
type CompleteInput = z.infer<typeof completeAppointmentSchema>;

export const BOOKING_HORIZON_DAYS = 60;
const ACTIVE_SLOT_STATUSES: AppointmentStatus[] = ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED"];

// ---------------------------------------------------------------------------
// Query shapes & serializers
// ---------------------------------------------------------------------------

const listInclude = {
  patient: { select: { id: true, mrn: true, fullName: true, phone: true } },
  doctor: { select: { id: true, specialization: true, user: { select: { fullName: true } } } },
  branch: { select: { id: true, name: true, code: true } },
  invoice: { select: { id: true, invoiceNumber: true, status: true, total: true, paidAmount: true } },
  _count: { select: { labOrders: true } },
} satisfies Prisma.AppointmentInclude;

type AppointmentListRow = Prisma.AppointmentGetPayload<{ include: typeof listInclude }>;

function serializeListRow(a: AppointmentListRow) {
  return {
    id: a.id,
    appointmentDate: a.appointmentDate,
    slotStart: a.slotStart,
    slotEnd: a.slotEnd,
    tokenNumber: a.tokenNumber,
    status: a.status as AppointmentStatus,
    chiefComplaint: a.chiefComplaint,
    needsRescheduleReason: a.needsRescheduleReason,
    checkedInAt: a.checkedInAt,
    consultationStartedAt: a.consultationStartedAt,
    completedAt: a.completedAt,
    cancelledAt: a.cancelledAt,
    cancellationReason: a.cancellationReason,
    version: a.version,
    createdAt: a.createdAt,
    patient: a.patient,
    doctor: { id: a.doctor.id, fullName: a.doctor.user.fullName, specialization: a.doctor.specialization },
    branch: a.branch,
    invoice: a.invoice ? serializeInvoiceSummary(a.invoice) : null,
    labOrdersCount: a._count.labOrders,
  };
}

// ---------------------------------------------------------------------------
// List & detail
// ---------------------------------------------------------------------------

export interface AppointmentListParams {
  date?: string | null;
  from?: string | null;
  to?: string | null;
  doctorId?: string | null;
  branchId?: string | null;
  statuses?: AppointmentStatus[] | null;
  patientId?: string | null;
  limit?: number;
}

export async function listAppointments(actor: Actor, params: AppointmentListParams = {}) {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST", "DOCTOR", "PATIENT"]);
  const where: Prisma.AppointmentWhereInput = {};

  if (actor.role === "PATIENT") {
    if (!actor.patientId) throw AppError.forbidden("Your account is not linked to a patient record.");
    where.patientId = actor.patientId;
  } else if (actor.role === "DOCTOR") {
    if (!actor.doctorId) throw AppError.forbidden("Your account is not linked to a doctor profile.");
    where.doctorId = actor.doctorId;
    if (params.patientId) where.patientId = params.patientId;
  } else {
    if (actor.role === "ADMIN") {
      if (params.branchId) where.branchId = params.branchId;
    } else {
      where.branchId = actor.branchId ?? "__none__";
    }
    if (params.doctorId) where.doctorId = params.doctorId;
    if (params.patientId) where.patientId = params.patientId;
  }

  if (params.statuses && params.statuses.length > 0) {
    where.status = { in: params.statuses };
  }

  if (params.date) {
    where.appointmentDate = params.date;
  } else if (params.from || params.to) {
    where.appointmentDate = {
      ...(params.from ? { gte: params.from } : {}),
      ...(params.to ? { lte: params.to } : {}),
    };
  }

  const limit = Math.min(400, Math.max(1, params.limit ?? 200));
  const rows = await prisma.appointment.findMany({
    where,
    include: listInclude,
    orderBy: params.date ? [{ slotStart: "asc" }, { tokenNumber: "asc" }] : [{ appointmentDate: "desc" }, { slotStart: "asc" }],
    take: limit,
  });
  return { items: rows.map(serializeListRow) };
}

const detailInclude = {
  patient: {
    select: {
      id: true,
      mrn: true,
      fullName: true,
      phone: true,
      email: true,
      gender: true,
      dateOfBirth: true,
      bloodGroup: true,
      allergies: true,
      userId: true,
    },
  },
  doctor: {
    include: { user: { select: { fullName: true, email: true, phone: true } } },
  },
  branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
  invoice: {
    include: {
      items: true,
      payments: { orderBy: { paidAt: "desc" }, include: { receivedBy: { select: { fullName: true } } } },
      refunds: { orderBy: { refundedAt: "desc" }, include: { refundedBy: { select: { fullName: true } } } },
    },
  },
  labOrders: {
    orderBy: { createdAt: "desc" },
    include: {
      items: { select: { id: true, testName: true, testCode: true, resultValue: true, flag: true } },
      invoice: { select: { id: true, invoiceNumber: true, status: true, total: true, paidAmount: true } },
    },
  },
  bookedBy: { select: { fullName: true, role: true } },
  cancelledBy: { select: { fullName: true } },
} satisfies Prisma.AppointmentInclude;

type AppointmentDetailRow = Prisma.AppointmentGetPayload<{ include: typeof detailInclude }>;

export function serializeAppointmentDetail(a: AppointmentDetailRow) {
  return {
    id: a.id,
    appointmentDate: a.appointmentDate,
    slotStart: a.slotStart,
    slotEnd: a.slotEnd,
    tokenNumber: a.tokenNumber,
    status: a.status as AppointmentStatus,
    chiefComplaint: a.chiefComplaint,
    needsRescheduleReason: a.needsRescheduleReason,
    checkedInAt: a.checkedInAt,
    consultationStartedAt: a.consultationStartedAt,
    completedAt: a.completedAt,
    cancelledAt: a.cancelledAt,
    cancellationReason: a.cancellationReason,
    consultationNotes: a.consultationNotes,
    diagnosis: a.diagnosis,
    followUpDate: a.followUpDate,
    version: a.version,
    createdAt: a.createdAt,
    patient: { ...a.patient, userId: undefined },
    doctor: {
      id: a.doctor.id,
      fullName: a.doctor.user.fullName,
      email: a.doctor.user.email,
      specialization: a.doctor.specialization,
      qualifications: a.doctor.qualifications,
      consultationFee: toNum(a.doctor.consultationFee),
    },
    branch: a.branch,
    invoice: a.invoice
      ? {
          ...serializeInvoiceSummary(a.invoice),
          subtotal: toNum(a.invoice.subtotal),
          discountAmount: toNum(a.invoice.discountAmount),
          discountReason: a.invoice.discountReason,
          refundedAmount: toNum(a.invoice.refundedAmount),
          cancellationReason: a.invoice.cancellationReason,
          createdAt: a.invoice.createdAt,
          items: a.invoice.items.map((i) => ({
            id: i.id,
            description: i.description,
            sourceType: i.sourceType,
            quantity: i.quantity,
            unitPrice: toNum(i.unitPrice),
            lineTotal: toNum(i.lineTotal),
          })),
          payments: a.invoice.payments.map((p) => ({
            id: p.id,
            receiptNumber: p.receiptNumber,
            amount: toNum(p.amount),
            method: p.method,
            reference: p.reference,
            note: p.note,
            paidAt: p.paidAt,
            receivedBy: p.receivedBy.fullName,
          })),
          refunds: a.invoice.refunds.map((r) => ({
            id: r.id,
            refundNumber: r.refundNumber,
            amount: toNum(r.amount),
            reason: r.reason,
            method: r.method,
            refundedAt: r.refundedAt,
            refundedBy: r.refundedBy.fullName,
          })),
        }
      : null,
    labOrders: a.labOrders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      createdAt: o.createdAt,
      tests: o.items.map((i) => i.testName),
      invoice: o.invoice ? serializeInvoiceSummary(o.invoice) : null,
    })),
    bookedBy: a.bookedBy ? { fullName: a.bookedBy.fullName, role: a.bookedBy.role } : null,
    cancelledBy: a.cancelledBy ? { fullName: a.cancelledBy.fullName } : null,
  };
}

export async function getAppointment(actor: Actor, id: string) {
  const appointment = await prisma.appointment.findUnique({ where: { id }, include: detailInclude });
  if (!appointment) throw AppError.notFound("appointment");

  if (actor.role === "PATIENT") {
    if (actor.patientId !== appointment.patientId) throw AppError.notFound("appointment");
  } else if (actor.role === "DOCTOR") {
    if (actor.doctorId !== appointment.doctorId) throw AppError.forbidden("You can only view appointments assigned to you.");
  } else {
    assertRole(actor.role, ["ADMIN", "RECEPTIONIST"]);
    assertBranchAccess(actor, appointment.branchId);
  }

  return serializeAppointmentDetail(appointment);
}

// ---------------------------------------------------------------------------
// Slot availability
// ---------------------------------------------------------------------------

function assertBookableDate(date: string, today: string): void {
  if (date < today) throw AppError.unprocessable("Appointments cannot be booked for a past date.", "PAST_DATE");
  if (date > addDays(today, BOOKING_HORIZON_DAYS)) {
    throw AppError.unprocessable(`Appointments can be booked at most ${BOOKING_HORIZON_DAYS} days in advance.`, "TOO_FAR");
  }
}

export async function getAvailability(doctorId: string, date: string) {
  const today = todayDhaka();
  if (!isValidDateString(date)) throw AppError.unprocessable("Enter a valid date (YYYY-MM-DD).", "INVALID_DATE");
  assertBookableDate(date, today);

  const plan = await loadDoctorDayPlan(prisma, doctorId, date);
  if (!plan.doctor || !plan.doctor.user.isActive) throw AppError.notFound("doctor");

  const overrideSpec = overrideToSpec(plan.override);
  const slots = generateSlots(date, plan.weekly, overrideSpec);
  const booked = new Set(plan.appointments.map((a) => new Date(a.slotStart).getTime()));
  const now = Date.now();
  const accepting = plan.doctor.isAcceptingAppointments;

  const items = slots.map((s) => ({
    startTime: s.startTime,
    endTime: s.endTime,
    slotStart: s.slotStart.toISOString(),
    slotEnd: s.slotEnd.toISOString(),
    branchId: s.branchId ?? plan.doctor!.user.branchId,
    available: accepting && s.slotStart.getTime() > now && !booked.has(s.slotStart.getTime()),
  }));

  return {
    doctor: {
      id: plan.doctor.id,
      fullName: plan.doctor.user.fullName,
      specialization: plan.doctor.specialization,
      consultationFee: toNum(plan.doctor.consultationFee),
      branchId: plan.doctor.user.branchId,
      branchName: plan.doctor.user.branch?.name ?? null,
      isAcceptingAppointments: accepting,
    },
    date,
    dayOfWeek: new Date(`${date}T00:00:00Z`).getUTCDay(),
    override: plan.override
      ? {
          type: plan.override.type as OverrideType,
          startTime: plan.override.startTime,
          endTime: plan.override.endTime,
          reason: plan.override.reason,
        }
      : null,
    slots: items,
    availableCount: items.filter((s) => s.available).length,
  };
}

// ---------------------------------------------------------------------------
// Booking
// ---------------------------------------------------------------------------

export async function bookAppointment(actor: Actor, input: BookInput) {
  assertRole(actor.role, ["PATIENT", "RECEPTIONIST", "ADMIN"]);
  const today = todayDhaka();
  assertBookableDate(input.date, today);

  const appointmentId = await runTransaction(async (tx) => {
    // Serialise every booking for the same doctor + date. This keeps slot
    // double-booking and token numbering consistent under concurrent requests.
    await acquireLock(tx, `booking:${input.doctorId}:${input.date}`);

    const plan = await loadDoctorDayPlan(tx, input.doctorId, input.date);
    const doctor = plan.doctor;
    if (!doctor || !doctor.user.isActive) throw AppError.notFound("doctor");
    const doctorName = `Dr. ${doctor.user.fullName}`;
    if (!doctor.isAcceptingAppointments) {
      throw AppError.unprocessable(`${doctorName} is not accepting new appointments right now.`, "NOT_ACCEPTING");
    }
    const doctorBranchId = doctor.user.branchId;
    if (!doctorBranchId) throw AppError.unprocessable(`${doctorName} is not assigned to a branch yet.`, "NO_BRANCH");
    if (actor.role === "RECEPTIONIST") assertBranchAccess(actor, doctorBranchId);

    let patientId: string;
    if (actor.role === "PATIENT") {
      if (!actor.patientId) throw AppError.forbidden("Your account is not linked to a patient record.");
      patientId = actor.patientId;
    } else {
      if (!input.patientId) throw AppError.unprocessable("Select a patient for this appointment.", "PATIENT_REQUIRED");
      patientId = input.patientId;
    }
    const patient = await tx.patient.findUnique({
      where: { id: patientId },
      include: { user: { select: { id: true } }, registrationBranch: { select: { name: true } } },
    });
    if (!patient) throw AppError.notFound("patient");

    const overrideSpec = overrideToSpec(plan.override);
    const slots = generateSlots(input.date, plan.weekly, overrideSpec);
    const slot = slots.find((s) => s.startTime === input.startTime);
    if (!slot) {
      if (plan.override?.type === "DAY_OFF") {
        throw AppError.unprocessable(
          `${doctorName} is unavailable on ${formatDate(input.date, "weekday")} (${plan.override.reason}). Please choose another date.`,
          "SLOT_UNAVAILABLE",
        );
      }
      throw AppError.unprocessable(
        `${input.startTime} is not part of ${doctorName}'s schedule on ${formatDate(input.date)}. Please pick an available slot.`,
        "SLOT_UNAVAILABLE",
      );
    }
    if (slot.slotStart.getTime() <= Date.now()) {
      throw AppError.unprocessable("That time slot has already passed. Please pick a later slot.", "SLOT_PASSED");
    }
    const taken = plan.appointments.some((a) => new Date(a.slotStart).getTime() === slot.slotStart.getTime());
    if (taken) {
      throw AppError.conflict("Sorry, that slot was just booked by someone else. Please pick another available time.", "SLOT_TAKEN");
    }

    const maxToken = await tx.appointment.aggregate({
      where: { doctorId: input.doctorId, appointmentDate: input.date },
      _max: { tokenNumber: true },
    });
    const tokenNumber = (maxToken._max.tokenNumber ?? 0) + 1;

    const branchId = slot.branchId ?? doctorBranchId;
    const appointment = await tx.appointment.create({
      data: {
        appointmentDate: input.date,
        slotStart: slot.slotStart,
        slotEnd: slot.slotEnd,
        tokenNumber,
        status: "SCHEDULED",
        patientId,
        doctorId: input.doctorId,
        branchId,
        chiefComplaint: input.chiefComplaint,
        bookedById: actor.id,
      },
    });

    const fee = toNum(doctor.consultationFee);
    const invoiceNumber = await nextInvoiceNumber(tx, today);
    await tx.invoice.create({
      data: {
        invoiceNumber,
        patientId,
        branchId,
        appointmentId: appointment.id,
        status: computeInvoiceStatus({ total: fee, paidAmount: 0, cancelled: false }),
        subtotal: fee,
        discountAmount: 0,
        total: fee,
        paidAmount: 0,
        createdById: actor.id,
        items: {
          create: [
            {
              description: `Consultation — ${doctorName} (${doctor.specialization})`,
              sourceType: "CONSULTATION",
              quantity: 1,
              unitPrice: fee,
              lineTotal: fee,
            },
          ],
        },
      },
    });

    await notifyUsers(tx, [patient.user?.id], {
      type: "APPOINTMENT_BOOKED",
      title: "Appointment confirmed",
      body: `${doctorName} · ${formatDate(input.date, "weekday")} at ${formatTime(slot.slotStart)} · ${doctor.user.branch?.name ?? "clinic"}. Your token is #${tokenNumber}. Please arrive 10 minutes early.`,
      link: "/portal/appointments",
    });

    await recordAudit(tx, {
      actor,
      entityType: "Appointment",
      entityId: appointment.id,
      action: "BOOK",
      summary: `Booked ${patient.fullName} (${patient.mrn}) with ${doctorName} on ${formatDate(input.date, "weekday")} at ${formatTime(slot.slotStart)} — token #${tokenNumber}`,
      branchId,
      diff: {
        status: { from: null, to: "SCHEDULED" },
        slot: { from: null, to: `${input.date} ${slot.startTime}–${slot.endTime}` },
        tokenNumber: { from: null, to: tokenNumber },
      },
      ipAddress: actor.ip,
    });

    return appointment.id;
  });

  return getAppointment(actor, appointmentId);
}

// ---------------------------------------------------------------------------
// Check-in
// ---------------------------------------------------------------------------

export async function checkInAppointment(actor: Actor, id: string) {
  assertRole(actor.role, ["RECEPTIONIST", "ADMIN"]);

  return runTransaction(async (tx) => {
    await acquireLock(tx, `appt:${id}`);
    const appointment = await tx.appointment.findUnique({
      where: { id },
      include: { patient: { select: { fullName: true, mrn: true, userId: true } }, doctor: { include: { user: { select: { fullName: true } } } } },
    });
    if (!appointment) throw AppError.notFound("appointment");
    assertBranchAccess(actor, appointment.branchId);
    if (appointment.status !== "SCHEDULED") {
      throw AppError.conflict(
        `Only scheduled appointments can be checked in. This appointment is "${APPOINTMENT_STATUS_LABELS[appointment.status as AppointmentStatus]}".`,
        "INVALID_STATUS",
      );
    }
    const today = todayDhaka();
    if (appointment.appointmentDate !== today) {
      throw AppError.unprocessable(
        `Check-in opens on the day of the appointment (${formatDate(appointment.appointmentDate, "weekday")}).`,
        "NOT_TODAY",
      );
    }

    const updated = await tx.appointment.updateMany({
      where: { id, status: "SCHEDULED" },
      data: { status: "CHECKED_IN", checkedInAt: new Date(), version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw AppError.conflict("This appointment was just updated by someone else. Please refresh.", "CONCURRENT_UPDATE");
    }

    await recordAudit(tx, {
      actor,
      entityType: "Appointment",
      entityId: id,
      action: "CHECK_IN",
      summary: `Checked in ${appointment.patient.fullName} (token #${appointment.tokenNumber}) for Dr. ${appointment.doctor.user.fullName}`,
      branchId: appointment.branchId,
      diff: { status: { from: "SCHEDULED", to: "CHECKED_IN" } },
      ipAddress: actor.ip,
    });

    return { id, status: "CHECKED_IN" as const, tokenNumber: appointment.tokenNumber };
  });
}

// ---------------------------------------------------------------------------
// Live queue
// ---------------------------------------------------------------------------

const queueVisitInclude = {
  patient: { select: { id: true, mrn: true, fullName: true, phone: true } },
  invoice: { select: { id: true, invoiceNumber: true, status: true, total: true, paidAmount: true } },
} satisfies Prisma.AppointmentInclude;

type QueueVisitRow = Prisma.AppointmentGetPayload<{ include: typeof queueVisitInclude }>;

function serializeQueueVisit(v: QueueVisitRow) {
  return {
    id: v.id,
    tokenNumber: v.tokenNumber,
    status: v.status as AppointmentStatus,
    slotStart: v.slotStart,
    slotEnd: v.slotEnd,
    checkedInAt: v.checkedInAt,
    consultationStartedAt: v.consultationStartedAt,
    completedAt: v.completedAt,
    patient: v.patient,
    invoice: v.invoice ? serializeInvoiceSummary(v.invoice) : null,
  };
}

export async function callNextPatient(actor: Actor, input: { doctorId: string; date?: string | null }) {
  assertRole(actor.role, ["DOCTOR", "RECEPTIONIST", "ADMIN"]);
  const today = todayDhaka();
  const date = input.date || today;
  if (date !== today) {
    throw AppError.unprocessable("Queue actions are only available for today's patients.", "NOT_TODAY");
  }
  if (actor.role === "DOCTOR" && actor.doctorId !== input.doctorId) {
    throw AppError.forbidden("Doctors can only call patients from their own queue.");
  }

  return runTransaction(async (tx) => {
    // Serialise every queue action for this doctor + day.
    await acquireLock(tx, `queue:${input.doctorId}:${date}`);

    const doctor = await tx.doctorProfile.findUnique({
      where: { id: input.doctorId },
      include: { user: { select: { fullName: true, branchId: true, isActive: true } } },
    });
    if (!doctor || !doctor.user.isActive) throw AppError.notFound("doctor");
    assertBranchAccess(actor, doctor.user.branchId);
    const doctorName = `Dr. ${doctor.user.fullName}`;

    const inProgress = await tx.appointment.findFirst({
      where: { doctorId: input.doctorId, appointmentDate: date, status: "IN_CONSULTATION" },
      select: { id: true, tokenNumber: true },
    });
    if (inProgress) {
      throw AppError.conflict(
        `${doctorName} is still in consultation with token #${inProgress.tokenNumber}. Complete that consultation before calling the next patient.`,
        "CONSULTATION_IN_PROGRESS",
        { appointmentId: inProgress.id, tokenNumber: inProgress.tokenNumber },
      );
    }

    const next = await tx.appointment.findFirst({
      where: { doctorId: input.doctorId, appointmentDate: date, status: "CHECKED_IN" },
      orderBy: [{ tokenNumber: "asc" }],
      include: { patient: { select: { fullName: true, userId: true } } },
    });
    if (!next) {
      throw AppError.conflict(`No checked-in patients are waiting for ${doctorName}.`, "NO_PATIENT_WAITING");
    }

    const updated = await tx.appointment.updateMany({
      where: { id: next.id, status: "CHECKED_IN" },
      data: { status: "IN_CONSULTATION", consultationStartedAt: new Date(), version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw AppError.conflict("The queue changed at the same moment. Please try again.", "CONCURRENT_UPDATE");
    }

    await notifyUsers(tx, [next.patient.userId], {
      type: "QUEUE_TURN",
      title: "It's your turn",
      body: `Token #${next.tokenNumber} — please proceed to ${doctorName}'s room now.`,
      link: "/portal",
    });

    await recordAudit(tx, {
      actor,
      entityType: "Appointment",
      entityId: next.id,
      action: "START_CONSULTATION",
      summary: `Called token #${next.tokenNumber} ${next.patient.fullName} for ${doctorName}`,
      branchId: next.branchId,
      diff: { status: { from: "CHECKED_IN", to: "IN_CONSULTATION" } },
      ipAddress: actor.ip,
    });

    return { id: next.id, tokenNumber: next.tokenNumber, patientName: next.patient.fullName };
  });
}

export async function completeConsultation(actor: Actor, id: string, input: CompleteInput) {
  assertRole(actor.role, ["DOCTOR", "ADMIN"]);
  const today = todayDhaka();
  if (input.followUpDate && input.followUpDate < today) {
    throw AppError.unprocessable("Follow-up date cannot be in the past.", "INVALID_DATE");
  }

  return runTransaction(async (tx) => {
    await acquireLock(tx, `appt:${id}`);
    const appointment = await tx.appointment.findUnique({
      where: { id },
      include: {
        patient: { select: { fullName: true, userId: true } },
        doctor: { include: { user: { select: { fullName: true } } } },
      },
    });
    if (!appointment) throw AppError.notFound("appointment");
    if (actor.role === "DOCTOR" && appointment.doctorId !== actor.doctorId) {
      throw AppError.forbidden("Doctors can only complete their own consultations.");
    }
    if (appointment.status !== "IN_CONSULTATION") {
      throw AppError.conflict(
        `Only an in-progress consultation can be completed. This appointment is "${APPOINTMENT_STATUS_LABELS[appointment.status as AppointmentStatus]}".`,
        "INVALID_STATUS",
      );
    }

    const updated = await tx.appointment.updateMany({
      where: { id, status: "IN_CONSULTATION" },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        consultationNotes: input.consultationNotes,
        diagnosis: input.diagnosis,
        followUpDate: input.followUpDate,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw AppError.conflict("This appointment was just updated by someone else. Please refresh.", "CONCURRENT_UPDATE");
    }

    await notifyUsers(tx, [appointment.patient.userId], {
      type: "APPOINTMENT_BOOKED",
      title: "Consultation completed",
      body: `Your consultation with Dr. ${appointment.doctor.user.fullName} is complete.${input.followUpDate ? ` A follow-up visit is advised on ${formatDate(input.followUpDate, "weekday")}.` : ""}`,
      link: "/portal/appointments",
    });

    await recordAudit(tx, {
      actor,
      entityType: "Appointment",
      entityId: id,
      action: "COMPLETE_CONSULTATION",
      summary: `Completed consultation for ${appointment.patient.fullName} (token #${appointment.tokenNumber}) — Dr. ${appointment.doctor.user.fullName}`,
      branchId: appointment.branchId,
      diff: {
        status: { from: "IN_CONSULTATION", to: "COMPLETED" },
        diagnosis: { from: appointment.diagnosis, to: input.diagnosis },
        followUpDate: { from: appointment.followUpDate, to: input.followUpDate },
      },
      ipAddress: actor.ip,
    });

    return { id, status: "COMPLETED" as const };
  });
}

// ---------------------------------------------------------------------------
// Cancel / no-show
// ---------------------------------------------------------------------------

export async function cancelAppointment(
  actor: Actor,
  id: string,
  input: z.infer<typeof cancelAppointmentSchema>,
) {
  assertRole(actor.role, ["PATIENT", "RECEPTIONIST", "ADMIN"]);

  return runTransaction(async (tx) => {
    await acquireLock(tx, `appt:${id}`);
    const appointment = await tx.appointment.findUnique({
      where: { id },
      include: {
        patient: { select: { fullName: true, mrn: true, userId: true } },
        doctor: { include: { user: { select: { id: true, fullName: true } } } },
        invoice: true,
      },
    });
    if (!appointment) throw AppError.notFound("appointment");

    if (actor.role === "PATIENT") {
      if (actor.patientId !== appointment.patientId) throw AppError.notFound("appointment");
    } else {
      assertBranchAccess(actor, appointment.branchId);
    }

    const cancellable: AppointmentStatus[] = ["SCHEDULED", "CHECKED_IN", "NEEDS_RESCHEDULE"];
    if (!cancellable.includes(appointment.status as AppointmentStatus)) {
      throw AppError.conflict(
        `This appointment can no longer be cancelled because it is "${APPOINTMENT_STATUS_LABELS[appointment.status as AppointmentStatus]}".`,
        "INVALID_STATUS",
      );
    }

    const now = new Date();
    const updated = await tx.appointment.updateMany({
      where: { id, status: { in: cancellable } },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelledById: actor.id,
        cancellationReason: input.reason,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw AppError.conflict("This appointment was just updated by someone else. Please refresh.", "CONCURRENT_UPDATE");
    }

    let refundableAmount = 0;
    let invoiceCancelled = false;
    if (appointment.invoice && appointment.invoice.status !== "CANCELLED") {
      const paid = toNum(appointment.invoice.paidAmount);
      if (paid <= 0) {
        // Nothing was paid: cancel the invoice together with the appointment.
        await tx.invoice.update({
          where: { id: appointment.invoice.id },
          data: {
            status: "CANCELLED",
            cancellationReason: `Appointment cancelled: ${input.reason}`,
            cancelledAt: now,
            cancelledById: actor.id,
            version: { increment: 1 },
          },
        });
        invoiceCancelled = true;
        await recordAudit(tx, {
          actor,
          entityType: "Invoice",
          entityId: appointment.invoice.id,
          action: "CANCEL",
          summary: `Invoice ${appointment.invoice.invoiceNumber} cancelled automatically because the appointment was cancelled`,
          branchId: appointment.branchId,
          reason: input.reason,
          diff: { status: { from: appointment.invoice.status, to: "CANCELLED" } },
          ipAddress: actor.ip,
        });
      } else {
        refundableAmount = round2(paid);
      }
    }

    const doctorName = `Dr. ${appointment.doctor.user.fullName}`;
    const when = `${formatDate(appointment.appointmentDate, "weekday")} at ${formatTime(appointment.slotStart)}`;

    await notifyUsers(tx, [appointment.patient.userId], {
      type: "APPOINTMENT_CANCELLED",
      title: "Appointment cancelled",
      body: `Your appointment with ${doctorName} on ${when} was cancelled.${refundableAmount > 0 ? ` ${formatMoney(refundableAmount)} already paid is refundable at reception.` : ""}`,
      link: "/portal/appointments",
    });
    await notifyUsers(tx, [appointment.doctor.user.id], {
      type: "APPOINTMENT_CANCELLED",
      title: "Appointment cancelled",
      body: `${appointment.patient.fullName} (token #${appointment.tokenNumber}) cancelled the appointment on ${when}. Reason: ${input.reason}`,
      link: `/appointments?date=${appointment.appointmentDate}`,
    });

    await recordAudit(tx, {
      actor,
      entityType: "Appointment",
      entityId: id,
      action: "CANCEL",
      summary: `Cancelled appointment for ${appointment.patient.fullName} with ${doctorName} on ${when}: ${input.reason}`,
      branchId: appointment.branchId,
      reason: input.reason,
      diff: { status: { from: appointment.status, to: "CANCELLED" } },
      ipAddress: actor.ip,
    });

    return { id, status: "CANCELLED" as const, refundableAmount, invoiceCancelled };
  });
}

export async function markNoShow(actor: Actor, id: string, note?: string | null) {
  assertRole(actor.role, ["RECEPTIONIST", "ADMIN"]);

  return runTransaction(async (tx) => {
    await acquireLock(tx, `appt:${id}`);
    const appointment = await tx.appointment.findUnique({
      where: { id },
      include: {
        patient: { select: { fullName: true, userId: true } },
        doctor: { include: { user: { select: { fullName: true } } } },
      },
    });
    if (!appointment) throw AppError.notFound("appointment");
    assertBranchAccess(actor, appointment.branchId);

    if (appointment.status !== "SCHEDULED" && appointment.status !== "CHECKED_IN") {
      throw AppError.conflict(
        `A no-show can only be recorded for scheduled or checked-in patients. This appointment is "${APPOINTMENT_STATUS_LABELS[appointment.status as AppointmentStatus]}".`,
        "INVALID_STATUS",
      );
    }
    const today = todayDhaka();
    if (appointment.appointmentDate !== today) {
      throw AppError.unprocessable("No-shows can only be recorded on the appointment date.", "NOT_TODAY");
    }

    const reason = note?.trim() || "Patient did not show up";
    const updated = await tx.appointment.updateMany({
      where: { id, status: { in: ["SCHEDULED", "CHECKED_IN"] } },
      data: { status: "NO_SHOW", cancelledAt: new Date(), cancelledById: actor.id, cancellationReason: reason, version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw AppError.conflict("This appointment was just updated by someone else. Please refresh.", "CONCURRENT_UPDATE");
    }

    await notifyUsers(tx, [appointment.patient.userId], {
      type: "APPOINTMENT_CANCELLED",
      title: "Missed appointment",
      body: `You were marked as a no-show for your appointment with Dr. ${appointment.doctor.user.fullName} on ${formatDate(appointment.appointmentDate)} at ${formatTime(appointment.slotStart)}. Please book a new slot if you still need to see the doctor.`,
      link: "/portal/appointments",
    });

    await recordAudit(tx, {
      actor,
      entityType: "Appointment",
      entityId: id,
      action: "MARK_NO_SHOW",
      summary: `Marked token #${appointment.tokenNumber} ${appointment.patient.fullName} as no-show (Dr. ${appointment.doctor.user.fullName})`,
      branchId: appointment.branchId,
      reason,
      diff: { status: { from: appointment.status, to: "NO_SHOW" } },
      ipAddress: actor.ip,
    });

    return { id, status: "NO_SHOW" as const };
  });
}

// ---------------------------------------------------------------------------
// Reschedule
// ---------------------------------------------------------------------------

export async function rescheduleAppointment(actor: Actor, id: string, input: RescheduleInput) {
  assertRole(actor.role, ["PATIENT", "RECEPTIONIST", "ADMIN"]);
  const today = todayDhaka();
  assertBookableDate(input.date, today);

  await runTransaction(async (tx) => {
    const preview = await tx.appointment.findUnique({ where: { id }, select: { doctorId: true, appointmentDate: true } });
    if (!preview) throw AppError.notFound("appointment");

    // Lock both the old and the new doctor-day buckets in a deterministic order.
    await acquireLocks(tx, [`booking:${preview.doctorId}:${preview.appointmentDate}`, `booking:${preview.doctorId}:${input.date}`]);

    const appointment = await tx.appointment.findUnique({
      where: { id },
      include: {
        patient: { select: { fullName: true, mrn: true, userId: true } },
        doctor: { include: { user: { select: { id: true, fullName: true, branchId: true, isActive: true } } } },
        invoice: true,
      },
    });
    if (!appointment) throw AppError.notFound("appointment");

    if (actor.role === "PATIENT") {
      if (actor.patientId !== appointment.patientId) throw AppError.notFound("appointment");
    } else {
      assertBranchAccess(actor, appointment.branchId);
    }

    const reschedulable: AppointmentStatus[] = ["SCHEDULED", "CHECKED_IN", "NEEDS_RESCHEDULE"];
    if (!reschedulable.includes(appointment.status as AppointmentStatus)) {
      throw AppError.conflict(
        `This appointment cannot be rescheduled because it is "${APPOINTMENT_STATUS_LABELS[appointment.status as AppointmentStatus]}".`,
        "INVALID_STATUS",
      );
    }
    if (!appointment.doctor.user.isActive) {
      throw AppError.unprocessable("This doctor is no longer available. Please cancel and book with another doctor.", "DOCTOR_INACTIVE");
    }
    if (dhakaInstant(input.date, input.startTime).getTime() === new Date(appointment.slotStart).getTime()) {
      throw AppError.unprocessable("The new slot is the same as the current appointment.", "SAME_SLOT");
    }

    const plan = await loadDoctorDayPlan(tx, appointment.doctorId, input.date, { excludeAppointmentId: id });
    const overrideSpec = overrideToSpec(plan.override);
    const slots = generateSlots(input.date, plan.weekly, overrideSpec);
    const slot = slots.find((s) => s.startTime === input.startTime);
    const doctorName = `Dr. ${appointment.doctor.user.fullName}`;

    if (!slot) {
      if (plan.override?.type === "DAY_OFF") {
        throw AppError.unprocessable(
          `${doctorName} is unavailable on ${formatDate(input.date, "weekday")} (${plan.override.reason}). Please choose another date.`,
          "SLOT_UNAVAILABLE",
        );
      }
      throw AppError.unprocessable(
        `${input.startTime} is not part of ${doctorName}'s schedule on ${formatDate(input.date)}. Please pick an available slot.`,
        "SLOT_UNAVAILABLE",
      );
    }
    if (slot.slotStart.getTime() <= Date.now()) {
      throw AppError.unprocessable("That time slot has already passed. Please pick a later slot.", "SLOT_PASSED");
    }
    const taken = plan.appointments.some((a) => new Date(a.slotStart).getTime() === slot.slotStart.getTime());
    if (taken) {
      throw AppError.conflict("Sorry, that slot was just booked by someone else. Please pick another available time.", "SLOT_TAKEN");
    }

    const newBranchId = slot.branchId ?? appointment.doctor.user.branchId ?? appointment.branchId;
    if (actor.role === "RECEPTIONIST") assertBranchAccess(actor, newBranchId);

    let tokenNumber = appointment.tokenNumber;
    if (input.date !== appointment.appointmentDate) {
      const maxToken = await tx.appointment.aggregate({
        where: { doctorId: appointment.doctorId, appointmentDate: input.date },
        _max: { tokenNumber: true },
      });
      tokenNumber = (maxToken._max.tokenNumber ?? 0) + 1;
    }

    await tx.appointment.update({
      where: { id },
      data: {
        appointmentDate: input.date,
        slotStart: slot.slotStart,
        slotEnd: slot.slotEnd,
        tokenNumber,
        branchId: newBranchId,
        status: "SCHEDULED",
        checkedInAt: null,
        consultationStartedAt: null,
        needsRescheduleReason: null,
        version: { increment: 1 },
      },
    });

    if (appointment.invoice && appointment.invoice.status !== "CANCELLED" && toNum(appointment.invoice.paidAmount) === 0 && appointment.invoice.branchId !== newBranchId) {
      await tx.invoice.update({ where: { id: appointment.invoice.id }, data: { branchId: newBranchId } });
    }

    const oldWhen = `${formatDate(appointment.appointmentDate, "weekday")} at ${formatTime(appointment.slotStart)}`;
    const newWhen = `${formatDate(input.date, "weekday")} at ${formatTime(slot.slotStart)}`;
    const diff = buildDiff(
      {
        appointmentDate: appointment.appointmentDate,
        slotStart: appointment.slotStart,
        tokenNumber: appointment.tokenNumber,
        status: appointment.status,
      },
      {
        appointmentDate: input.date,
        slotStart: slot.slotStart,
        tokenNumber,
        status: "SCHEDULED",
      },
    );

    await notifyUsers(tx, [appointment.patient.userId], {
      type: "APPOINTMENT_RESCHEDULED",
      title: "Appointment rescheduled",
      body: `${doctorName} · moved to ${newWhen} (${plan.doctor?.user.branch?.name ?? "clinic"}). Your new token is #${tokenNumber}.`,
      link: "/portal/appointments",
    });
    await notifyUsers(tx, [appointment.doctor.user.id], {
      type: "APPOINTMENT_RESCHEDULED",
      title: "Appointment rescheduled",
      body: `${appointment.patient.fullName} moved from ${oldWhen} to ${newWhen} (token #${tokenNumber}).${input.reason ? ` Reason: ${input.reason}` : ""}`,
      link: `/appointments?date=${input.date}`,
    });

    await recordAudit(tx, {
      actor,
      entityType: "Appointment",
      entityId: id,
      action: "RESCHEDULE",
      summary: `Rescheduled ${appointment.patient.fullName} (${doctorName}) from ${oldWhen} to ${newWhen} — new token #${tokenNumber}`,
      branchId: newBranchId,
      reason: input.reason,
      diff,
      ipAddress: actor.ip,
    });
  });

  return getAppointment(actor, id);
}

// ---------------------------------------------------------------------------
// Queue snapshots
// ---------------------------------------------------------------------------

async function loadQueueContext(doctorId: string, date: string) {
  const doctor = await prisma.doctorProfile.findUnique({
    where: { id: doctorId },
    include: { user: { select: { fullName: true, isActive: true, branchId: true, branch: { select: { name: true } } } } },
  });
  if (!doctor) throw AppError.notFound("doctor");

  const [visits, recentCompleted, lastCompleted, schedule] = await Promise.all([
    prisma.appointment.findMany({
      where: { doctorId, appointmentDate: date },
      orderBy: [{ tokenNumber: "asc" }],
      include: queueVisitInclude,
    }),
    prisma.appointment.findMany({
      where: {
        doctorId,
        status: "COMPLETED",
        consultationStartedAt: { not: null },
        completedAt: { gte: new Date(Date.now() - 30 * 24 * 3600 * 1000) },
      },
      select: { consultationStartedAt: true, completedAt: true },
      orderBy: { completedAt: "desc" },
      take: 40,
    }),
    prisma.appointment.findFirst({
      where: { doctorId, status: "COMPLETED", consultationStartedAt: { not: null }, completedAt: { not: null } },
      orderBy: { completedAt: "desc" },
      select: { consultationStartedAt: true, completedAt: true },
    }),
    prisma.doctorSchedule.findFirst({ where: { doctorId, isActive: true }, select: { slotMinutes: true } }),
  ]);

  const now = new Date();
  const histAvg = averageConsultationMinutes(recentCompleted);
  const comp = computeQueue(visits, {
    now,
    fallbackMinutes: schedule?.slotMinutes ?? 20,
    historicalAvgMinutes: histAvg,
  });

  return { doctor, visits, now, comp, histAvg, lastCompleted, recentCount: recentCompleted.length };
}

function minutesBetween(start?: Date | string | null, end?: Date | string | null): number | null {
  if (!start || !end) return null;
  const diff = (new Date(end).getTime() - new Date(start).getTime()) / 60_000;
  return Number.isFinite(diff) ? Math.max(0, Math.round(diff)) : null;
}

export async function getStaffQueue(actor: Actor, params: { doctorId: string; date?: string | null }) {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST"]);
  const date = params.date || todayDhaka();
  const ctx = await loadQueueContext(params.doctorId, date);
  const { doctor, visits, now, comp, histAvg, lastCompleted, recentCount } = ctx;

  if (actor.role === "DOCTOR" && actor.doctorId !== params.doctorId) {
    throw AppError.forbidden("Doctors can only view their own queue.");
  }
  assertBranchAccess(actor, doctor.user.branchId);

  const completed = visits
    .filter((v) => v.status === "COMPLETED")
    .sort((a, b) => new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime())
    .map((v) => ({
      ...serializeQueueVisit(v),
      waitedMinutes: minutesBetween(v.checkedInAt, v.consultationStartedAt),
      durationMinutes: minutesBetween(v.consultationStartedAt, v.completedAt),
    }));

  const upcoming = visits
    .filter((v) => v.status === "SCHEDULED")
    .sort((a, b) => new Date(a.slotStart).getTime() - new Date(b.slotStart).getTime())
    .map((v) => serializeQueueVisit(v));

  const needsReschedule = visits
    .filter((v) => v.status === "NEEDS_RESCHEDULE")
    .map((v) => ({ ...serializeQueueVisit(v), needsRescheduleReason: v.needsRescheduleReason }));

  return {
    doctor: {
      id: doctor.id,
      fullName: doctor.user.fullName,
      specialization: doctor.specialization,
      branchId: doctor.user.branchId,
      branchName: doctor.user.branch?.name ?? null,
    },
    date,
    isToday: date === todayDhaka(),
    generatedAt: now.toISOString(),
    current: comp.current
      ? {
          ...serializeQueueVisit(comp.current),
          waitedMinutes: minutesBetween(comp.current.checkedInAt, comp.current.consultationStartedAt),
          remainingMinutes: comp.inProgressRemainingMinutes,
        }
      : null,
    waiting: comp.waiting.map((w) => ({
      ...serializeQueueVisit(w.visit),
      position: w.position,
      estimatedStart: w.estimatedStart.toISOString(),
      estimatedWaitMinutes: w.estimatedWaitMinutes,
    })),
    upcoming,
    completed,
    needsReschedule,
    stats: {
      total: visits.length,
      waiting: comp.waitingCount,
      completed: comp.completedCount,
      avgConsultationMinutes: comp.avgConsultationMinutes,
      inProgressRemainingMinutes: comp.inProgressRemainingMinutes,
      lastConsultationMinutes: lastCompleted ? minutesBetween(lastCompleted.consultationStartedAt, lastCompleted.completedAt) : null,
      historySampleSize: recentCount,
      usingHistoricalAverage: histAvg !== null,
    },
  };
}

/**
 * Token-only queue snapshot for patients and waiting-room screens.
 * Deliberately excludes patient names, phone numbers, MRNs and invoices.
 */
export async function getPublicQueue(actor: Actor, params: { doctorId: string; date?: string | null }) {
  const date = params.date || todayDhaka();
  const ctx = await loadQueueContext(params.doctorId, date);
  const { doctor, now, comp } = ctx;
  if (actor.role === "DOCTOR" && actor.doctorId !== params.doctorId) {
    throw AppError.forbidden("Doctors can only view their own queue.");
  }
  if (actor.role !== "PATIENT" && actor.role !== "ADMIN" && actor.role !== "DOCTOR") {
    assertBranchAccess(actor, doctor.user.branchId);
  }

  return {
    doctor: {
      id: doctor.id,
      fullName: doctor.user.fullName,
      specialization: doctor.specialization,
      branchName: doctor.user.branch?.name ?? null,
    },
    date,
    isToday: date === todayDhaka(),
    generatedAt: now.toISOString(),
    current: comp.current
      ? {
          tokenNumber: comp.current.tokenNumber,
          startedAt: comp.current.consultationStartedAt,
          remainingMinutes: comp.inProgressRemainingMinutes,
        }
      : null,
    waiting: comp.waiting.map((w) => ({
      tokenNumber: w.visit.tokenNumber,
      position: w.position,
      slotStart: w.visit.slotStart,
      estimatedStart: w.estimatedStart.toISOString(),
      estimatedWaitMinutes: w.estimatedWaitMinutes,
    })),
    stats: {
      waitingCount: comp.waitingCount,
      completedCount: comp.completedCount,
      total: ctx.visits.length,
      avgConsultationMinutes: comp.avgConsultationMinutes,
      lastCalledToken: comp.current?.tokenNumber ?? null,
      nextToken: comp.waiting[0]?.visit.tokenNumber ?? null,
    },
  };
}

/** Compact queue signal used by the SSE stream to detect changes cheaply. */
export async function getQueueFingerprint(doctorId: string, date: string): Promise<string> {
  const [rows, payments] = await Promise.all([
    prisma.appointment.findMany({
      where: { doctorId, appointmentDate: date },
      select: { id: true, status: true, tokenNumber: true, checkedInAt: true, consultationStartedAt: true, completedAt: true, version: true },
      orderBy: { tokenNumber: "asc" },
    }),
    prisma.payment.count({
      where: {
        paidAt: { gte: dhakaInstant(date, "00:00"), lt: new Date(dhakaInstant(date, "00:00").getTime() + 24 * 3600 * 1000) },
        invoice: { appointment: { doctorId, appointmentDate: date } },
      },
    }),
  ]);
  return JSON.stringify({ rows, payments });
}

export type PublicQueueSnapshot = Awaited<ReturnType<typeof getPublicQueue>>;
export type StaffQueueSnapshot = Awaited<ReturnType<typeof getStaffQueue>>;
