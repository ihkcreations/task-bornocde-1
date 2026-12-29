import { prisma, runTransaction, type Tx } from "../db";
import { AppError } from "../errors";
import { acquireLock } from "../locks";
import { buildDiff, recordAudit } from "../audit";
import { assertBranchAccess, assertRole } from "../access";
import { notifyAdmins, notifyRole, notifyUsers } from "./notifications";
import {
  findAffectedAppointments,
  findOverlappingSession,
  generateSlots,
  isSlotWithinAvailability,
  isSlotWithinWindow,
  validateScheduleWindow,
  type OverrideSpec,
  type WeeklyWindow,
} from "../domain/scheduling";
import { addDays, dayOfWeek, formatDate, formatTime, isValidTimeString, timeToMinutes, todayDhaka, weekdayName } from "@/lib/format";
import { OVERRIDE_TYPE_LABELS, type OverrideType } from "@/lib/constants";
import type { Actor } from "../types";
import type { z } from "zod";
import type { createScheduleSchema, updateScheduleSchema } from "@/lib/schemas";
import { serializeSchedule } from "./doctors";

type CreateScheduleInput = z.infer<typeof createScheduleSchema>;
type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;
type OverrideInput = { doctorId: string; date: string; type: OverrideType; startTime?: string | null; endTime?: string | null; slotMinutes?: number | null; reason: string };

const ACTIVE_FUTURE_STATUSES = ["SCHEDULED", "CHECKED_IN"] as const;

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export async function getScheduleOverview(doctorId: string) {
  const doctor = await prisma.doctorProfile.findUnique({
    where: { id: doctorId },
    include: { user: { select: { fullName: true, branchId: true, branch: { select: { name: true } }, isActive: true } } },
  });
  if (!doctor) throw AppError.notFound("doctor");

  const today = todayDhaka();
  const [schedules, overrides] = await Promise.all([
    prisma.doctorSchedule.findMany({
      where: { doctorId },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    }),
    prisma.scheduleOverride.findMany({
      where: { doctorId, date: { gte: addDays(today, -14) } },
      orderBy: { date: "asc" },
      include: { createdBy: { select: { fullName: true } } },
    }),
  ]);

  return {
    doctor: {
      id: doctor.id,
      fullName: doctor.user.fullName,
      specialization: doctor.specialization,
      branchId: doctor.user.branchId,
      branchName: doctor.user.branch?.name ?? null,
      isActive: doctor.user.isActive,
      consultationFee: Number(doctor.consultationFee),
      isAcceptingAppointments: doctor.isAcceptingAppointments,
    },
    schedules: schedules.map(serializeSchedule),
    overrides: overrides.map(serializeOverride),
  };
}

function serializeOverride(o: {
  id: string;
  doctorId: string;
  branchId: string;
  date: string;
  type: OverrideType;
  startTime: string | null;
  endTime: string | null;
  slotMinutes: number | null;
  reason: string;
  createdById: string;
  createdAt: Date;
  createdBy?: { fullName: string } | null;
}) {
  return {
    id: o.id,
    doctorId: o.doctorId,
    branchId: o.branchId,
    date: o.date,
    type: o.type,
    startTime: o.startTime,
    endTime: o.endTime,
    slotMinutes: o.slotMinutes,
    reason: o.reason,
    createdById: o.createdById,
    createdByName: o.createdBy?.fullName ?? null,
    createdAt: o.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Weekly sessions
// ---------------------------------------------------------------------------

export async function createSchedule(actor: Actor, input: CreateScheduleInput) {
  assertRole(actor.role, ["ADMIN"]);

  return runTransaction(async (tx) => {
    const doctor = await tx.doctorProfile.findUnique({
      where: { id: input.doctorId },
      include: { user: { select: { fullName: true, branchId: true, isActive: true } } },
    });
    if (!doctor) throw AppError.notFound("doctor");
    if (!doctor.user.isActive) throw AppError.unprocessable("This doctor's account is inactive.");
    if (!doctor.user.branchId) throw AppError.unprocessable("Assign the doctor to a branch before adding schedule sessions.");

    const windowError = validateScheduleWindow(input.startTime, input.endTime, input.slotMinutes);
    if (windowError) throw AppError.unprocessable(windowError, "INVALID_SCHEDULE_WINDOW");

    const existing = await tx.doctorSchedule.findMany({
      where: { doctorId: input.doctorId, dayOfWeek: input.dayOfWeek, isActive: true },
    });
    const overlap = findOverlappingSession(input, existing);
    if (overlap) {
      throw AppError.conflict(
        `This session overlaps with the existing ${weekdayName(input.dayOfWeek)} session ${overlap.startTime}–${overlap.endTime}.`,
        "SCHEDULE_OVERLAP",
      );
    }

    const schedule = await tx.doctorSchedule.create({
      data: {
        doctorId: input.doctorId,
        branchId: doctor.user.branchId,
        dayOfWeek: input.dayOfWeek,
        startTime: input.startTime,
        endTime: input.endTime,
        slotMinutes: input.slotMinutes,
      },
    });

    await recordAudit(tx, {
      actor,
      entityType: "DoctorSchedule",
      entityId: schedule.id,
      action: "CREATE",
      summary: `Added ${weekdayName(input.dayOfWeek)} session ${input.startTime}–${input.endTime} (${input.slotMinutes}-min slots) for Dr. ${doctor.user.fullName}`,
      branchId: doctor.user.branchId,
      ipAddress: actor.ip,
    });

    return serializeSchedule(schedule);
  });
}

export async function updateSchedule(actor: Actor, scheduleId: string, input: UpdateScheduleInput) {
  assertRole(actor.role, ["ADMIN"]);

  return runTransaction(async (tx) => {
    await acquireLock(tx, `schedule:${scheduleId}`);
    const existing = await tx.doctorSchedule.findUnique({ where: { id: scheduleId } });
    if (!existing) throw AppError.notFound("schedule session");

    const next = {
      startTime: input.startTime ?? existing.startTime,
      endTime: input.endTime ?? existing.endTime,
      slotMinutes: input.slotMinutes ?? existing.slotMinutes,
      isActive: input.isActive ?? existing.isActive,
    };

    const windowError = validateScheduleWindow(next.startTime, next.endTime, next.slotMinutes);
    if (windowError) throw AppError.unprocessable(windowError, "INVALID_SCHEDULE_WINDOW");

    if (next.isActive) {
      const siblings = await tx.doctorSchedule.findMany({
        where: { doctorId: existing.doctorId, dayOfWeek: existing.dayOfWeek, isActive: true },
      });
      const overlap = findOverlappingSession(next, siblings, existing.id);
      if (overlap) {
        throw AppError.conflict(
          `This session would overlap with the existing ${weekdayName(existing.dayOfWeek)} session ${overlap.startTime}–${overlap.endTime}.`,
          "SCHEDULE_OVERLAP",
        );
      }
    }

    const touchesBookedSlots =
      next.startTime !== existing.startTime ||
      next.endTime !== existing.endTime ||
      next.slotMinutes !== existing.slotMinutes ||
      next.isActive !== existing.isActive;

    if (existing.isActive && touchesBookedSlots) {
      const today = todayDhaka();
      const horizon = addDays(today, 90);
      const candidates = await tx.appointment.findMany({
        where: {
          doctorId: existing.doctorId,
          status: { in: [...ACTIVE_FUTURE_STATUSES] },
          appointmentDate: { gte: today, lte: horizon },
        },
        select: {
          id: true,
          appointmentDate: true,
          slotStart: true,
          slotEnd: true,
          status: true,
          tokenNumber: true,
          patient: { select: { fullName: true } },
        },
      });
      const sameWeekday = candidates.filter((a) => dayOfWeek(a.appointmentDate) === existing.dayOfWeek);
      const dates = [...new Set(sameWeekday.map((a) => a.appointmentDate))];
      const overridden = new Set(
        (
          await tx.scheduleOverride.findMany({
            where: { doctorId: existing.doctorId, date: { in: dates } },
            select: { date: true },
          })
        ).map((o) => o.date),
      );
      const window = next.isActive ? { startTime: next.startTime, endTime: next.endTime, slotMinutes: next.slotMinutes } : null;
      const affected = sameWeekday.filter(
        (a) => !overridden.has(a.appointmentDate) && !isSlotWithinWindow(new Date(a.slotStart), new Date(a.slotEnd), a.appointmentDate, window),
      );
      if (affected.length > 0) {
        throw AppError.conflict(
          `This change would invalidate ${affected.length} upcoming appointment${affected.length === 1 ? "" : "s"} (e.g. ${affected[0].patient.fullName} on ${formatDate(affected[0].appointmentDate)}). Reschedule those patients first, or use a day-off / modified-hours override for specific dates.`,
          "SCHEDULE_IN_USE",
          {
            affectedCount: affected.length,
            examples: affected.slice(0, 3).map((a) => ({
              id: a.id,
              date: a.appointmentDate,
              tokenNumber: a.tokenNumber,
              patientName: a.patient.fullName,
            })),
          },
        );
      }
    }

    const changes: Record<string, unknown> = {};
    for (const key of ["startTime", "endTime", "slotMinutes", "isActive"] as const) {
      if (next[key] !== existing[key]) changes[key] = next[key];
    }
    if (Object.keys(changes).length === 0) return serializeSchedule(existing);

    const updated = await tx.doctorSchedule.update({ where: { id: scheduleId }, data: changes });
    const diff = buildDiff(existing as unknown as Record<string, unknown>, changes);
    await recordAudit(tx, {
      actor,
      entityType: "DoctorSchedule",
      entityId: scheduleId,
      action: "UPDATE",
      summary: `Updated ${weekdayName(existing.dayOfWeek)} session: ${existing.startTime}–${existing.endTime} (${existing.slotMinutes}m) → ${updated.startTime}–${updated.endTime} (${updated.slotMinutes}m)${updated.isActive ? "" : " [inactive]"}`,
      branchId: existing.branchId,
      diff,
      ipAddress: actor.ip,
    });
    return serializeSchedule(updated);
  });
}

export async function deleteSchedule(actor: Actor, scheduleId: string) {
  assertRole(actor.role, ["ADMIN"]);

  await runTransaction(async (tx) => {
    await acquireLock(tx, `schedule:${scheduleId}`);
    const existing = await tx.doctorSchedule.findUnique({ where: { id: scheduleId } });
    if (!existing) throw AppError.notFound("schedule session");

    if (existing.isActive) {
      const today = todayDhaka();
      const horizon = addDays(today, 90);
      const candidates = await tx.appointment.findMany({
        where: {
          doctorId: existing.doctorId,
          status: { in: [...ACTIVE_FUTURE_STATUSES] },
          appointmentDate: { gte: today, lte: horizon },
        },
        select: { id: true, appointmentDate: true, slotStart: true, slotEnd: true, status: true },
      });
      const sameWeekday = candidates.filter((a) => dayOfWeek(a.appointmentDate) === existing.dayOfWeek);
      const dates = [...new Set(sameWeekday.map((a) => a.appointmentDate))];
      const overridden = new Set(
        (
          await tx.scheduleOverride.findMany({
            where: { doctorId: existing.doctorId, date: { in: dates } },
            select: { date: true },
          })
        ).map((o) => o.date),
      );
      const remaining = await tx.doctorSchedule.findMany({
        where: { doctorId: existing.doctorId, dayOfWeek: existing.dayOfWeek, isActive: true },
      });
      const otherWindows = remaining.filter((s) => s.id !== scheduleId);
      const affected = sameWeekday.filter((a) => {
        if (overridden.has(a.appointmentDate)) return false;
        return !otherWindows.some((w) =>
          isSlotWithinWindow(new Date(a.slotStart), new Date(a.slotEnd), a.appointmentDate, {
            startTime: w.startTime,
            endTime: w.endTime,
            slotMinutes: w.slotMinutes,
          }),
        );
      });
      if (affected.length > 0) {
        throw AppError.conflict(
          `This session has ${affected.length} upcoming appointment${affected.length === 1 ? "" : "s"} booked (first on ${formatDate(affected[0].appointmentDate)}). Reschedule those patients first, or create a day-off override for the affected date instead of deleting the session.`,
          "SCHEDULE_IN_USE",
          { affectedCount: affected.length },
        );
      }
    }

    await tx.doctorSchedule.delete({ where: { id: scheduleId } });
    await recordAudit(tx, {
      actor,
      entityType: "DoctorSchedule",
      entityId: scheduleId,
      action: "DELETE",
      summary: `Removed ${weekdayName(existing.dayOfWeek)} session ${existing.startTime}–${existing.endTime} (${existing.slotMinutes}-min slots)`,
      branchId: existing.branchId,
      diff: { startTime: { from: existing.startTime, to: null }, endTime: { from: existing.endTime, to: null }, slotMinutes: { from: existing.slotMinutes, to: null } },
      ipAddress: actor.ip,
    });
  });
}

// ---------------------------------------------------------------------------
// Day-specific overrides (emergency leave / modified hours)
// ---------------------------------------------------------------------------

export async function createScheduleOverride(actor: Actor, input: OverrideInput) {
  assertRole(actor.role, ["DOCTOR", "ADMIN"]);
  if (actor.role === "DOCTOR" && actor.doctorId !== input.doctorId) {
    throw AppError.forbidden("Doctors can only change their own schedule.");
  }

  const today = todayDhaka();
  if (input.date < today) {
    throw AppError.unprocessable("Schedule changes can only be made for today or future dates.", "PAST_DATE");
  }

  const slotMinutes = input.slotMinutes ?? 20;
  if (input.type === "MODIFIED_HOURS") {
    const windowError = validateScheduleWindow(input.startTime ?? "", input.endTime ?? "", slotMinutes);
    if (windowError) throw AppError.unprocessable(windowError, "INVALID_SCHEDULE_WINDOW");
  }

  return runTransaction(async (tx) => {
    // Same lock used by booking/reschedule for this doctor + date.
    await acquireLock(tx, `booking:${input.doctorId}:${input.date}`);

    const doctor = await tx.doctorProfile.findUnique({
      where: { id: input.doctorId },
      include: { user: { select: { id: true, fullName: true, branchId: true, isActive: true } } },
    });
    if (!doctor) throw AppError.notFound("doctor");
    if (!doctor.user.isActive) throw AppError.unprocessable("This doctor's account is inactive.");
    if (!doctor.user.branchId) throw AppError.unprocessable("The doctor is not assigned to a branch.");
    if (actor.role !== "ADMIN") assertBranchAccess(actor, doctor.user.branchId);

    const existingOverride = await tx.scheduleOverride.findUnique({
      where: { doctorId_date: { doctorId: input.doctorId, date: input.date } },
    });
    if (existingOverride) {
      throw AppError.conflict(
        `A schedule change already exists for ${formatDate(input.date, "weekday")}. Remove it before creating another one.`,
        "OVERRIDE_EXISTS",
        { overrideId: existingOverride.id },
      );
    }

    const override = await tx.scheduleOverride.create({
      data: {
        doctorId: input.doctorId,
        branchId: doctor.user.branchId,
        date: input.date,
        type: input.type,
        startTime: input.type === "MODIFIED_HOURS" ? input.startTime : null,
        endTime: input.type === "MODIFIED_HOURS" ? input.endTime : null,
        slotMinutes: input.type === "MODIFIED_HOURS" ? slotMinutes : null,
        reason: input.reason,
        createdById: actor.id,
      },
    });

    const weekly: WeeklyWindow[] = (
      await tx.doctorSchedule.findMany({ where: { doctorId: input.doctorId, isActive: true } })
    ).map((s) => ({
      id: s.id,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      slotMinutes: s.slotMinutes,
      isActive: s.isActive,
      branchId: s.branchId,
    }));

    const overrideSpec: OverrideSpec = {
      type: input.type,
      startTime: override.startTime,
      endTime: override.endTime,
      slotMinutes: override.slotMinutes,
      branchId: override.branchId,
    };

    const appointments = await tx.appointment.findMany({
      where: { doctorId: input.doctorId, appointmentDate: input.date, status: { in: [...ACTIVE_FUTURE_STATUSES] } },
      include: { patient: { select: { id: true, userId: true, fullName: true, phone: true, mrn: true } } },
      orderBy: { tokenNumber: "asc" },
    });

    const affected = findAffectedAppointments(appointments, (a) =>
      isSlotWithinAvailability(new Date(a.slotStart), new Date(a.slotEnd), input.date, weekly, overrideSpec, override.branchId),
    );

    const reasonLabel =
      input.type === "DAY_OFF"
        ? `Doctor unavailable — ${input.reason}`
        : `Hours changed to ${override.startTime}–${override.endTime} — ${input.reason}`;

    const doctorName = `Dr. ${doctor.user.fullName}`;
    const dateLabel = formatDate(input.date, "weekday");

    for (const appointment of affected) {
      await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          status: "NEEDS_RESCHEDULE",
          needsRescheduleReason: reasonLabel,
          version: { increment: 1 },
        },
      });
      await recordAudit(tx, {
        actor,
        entityType: "Appointment",
        entityId: appointment.id,
        action: "SCHEDULE_CHANGED",
        summary: `Appointment (token #${appointment.tokenNumber}) marked "Needs reschedule": ${reasonLabel}`,
        branchId: appointment.branchId,
        diff: { status: { from: appointment.status, to: "NEEDS_RESCHEDULE" } },
        reason: input.reason,
        ipAddress: actor.ip,
      });
    }

    // Notify each affected patient individually (only those with a portal account).
    for (const a of affected) {
      await notifyUsers(tx, [a.patient.userId], {
        type: "SCHEDULE_CHANGED",
        title: "Your appointment needs a new time",
        body: `${doctorName}'s schedule on ${dateLabel} changed (${input.reason}). Your token #${a.tokenNumber} at ${formatTime(a.slotStart)} was released — please choose a new slot.`,
        link: "/portal/appointments",
      });
    }

    if (affected.length > 0) {
      await notifyRole(tx, "RECEPTIONIST", override.branchId, {
        type: "SCHEDULE_CHANGED",
        title: `${affected.length} appointment${affected.length === 1 ? "" : "s"} need rescheduling`,
        body: `${doctorName} — ${dateLabel}: ${reasonLabel}. Please contact the affected patients to rebook.`,
        link: `/appointments?date=${input.date}&status=NEEDS_RESCHEDULE`,
      });
      await notifyAdmins(tx, {
        type: "SCHEDULE_CHANGED",
        title: "Doctor schedule changed",
        body: `${doctorName} — ${dateLabel}: ${reasonLabel}. ${affected.length} appointment${affected.length === 1 ? "" : "s"} marked as needs reschedule.`,
        link: `/schedules?doctorId=${input.doctorId}`,
      });
    }
    if (actor.id !== doctor.user.id) {
      await notifyUsers(tx, [doctor.user.id], {
        type: "SCHEDULE_CHANGED",
        title: "Your schedule was updated",
        body: `${dateLabel}: ${OVERRIDE_TYPE_LABELS[input.type]} — ${input.reason}.${affected.length ? ` ${affected.length} appointment(s) were released and patients notified.` : ""}`,
        link: "/schedules",
      });
    }

    await recordAudit(tx, {
      actor,
      entityType: "ScheduleOverride",
      entityId: override.id,
      action: "CREATE",
      summary: `${OVERRIDE_TYPE_LABELS[input.type]} for ${doctorName} on ${dateLabel}${input.type === "MODIFIED_HOURS" ? ` (${override.startTime}–${override.endTime})` : ""}: ${input.reason}. ${affected.length} appointment(s) released.`,
      branchId: override.branchId,
      reason: input.reason,
      diff: {
        date: { from: null, to: input.date },
        type: { from: null, to: input.type },
        reason: { from: null, to: input.reason },
        affectedAppointments: { from: null, to: affected.length },
      },
      ipAddress: actor.ip,
    });

    return {
      override: serializeOverride(override),
      affectedCount: affected.length,
      affectedAppointments: affected.map((a) => ({
        id: a.id,
        tokenNumber: a.tokenNumber,
        patientName: a.patient.fullName,
        patientPhone: a.patient.phone,
        slotStart: a.slotStart,
      })),
    };
  });
}

export async function deleteScheduleOverride(actor: Actor, overrideId: string) {
  assertRole(actor.role, ["DOCTOR", "ADMIN"]);

  await runTransaction(async (tx) => {
    const override = await tx.scheduleOverride.findUnique({
      where: { id: overrideId },
      include: { doctor: { include: { user: { select: { fullName: true } } } } },
    });
    if (!override) throw AppError.notFound("schedule change");
    if (actor.role === "DOCTOR") {
      if (actor.doctorId !== override.doctorId) throw AppError.forbidden("Doctors can only change their own schedule.");
      assertBranchAccess(actor, override.branchId);
    }
    if (override.date < todayDhaka()) {
      throw AppError.unprocessable("Past schedule changes cannot be removed.", "PAST_DATE");
    }

    await tx.scheduleOverride.delete({ where: { id: overrideId } });
    await recordAudit(tx, {
      actor,
      entityType: "ScheduleOverride",
      entityId: overrideId,
      action: "DELETE",
      summary: `Removed ${OVERRIDE_TYPE_LABELS[override.type]} for Dr. ${override.doctor.user.fullName} on ${formatDate(override.date)} — regular weekly schedule applies again`,
      branchId: override.branchId,
      diff: {
        type: { from: override.type, to: null },
        reason: { from: override.reason, to: null },
      },
      ipAddress: actor.ip,
    });
  });
}

/** Exposed for availability: weekday sessions + override + booked slots. */
export async function loadDoctorDayPlan(
  db: Tx | typeof prisma,
  doctorId: string,
  date: string,
  opts: { excludeAppointmentId?: string; branchId?: string } = {},
) {
  const [doctor, weekly, override, appointments] = await Promise.all([
    db.doctorProfile.findUnique({
      where: { id: doctorId },
      include: { user: { select: { fullName: true, branchId: true, isActive: true, branch: { select: { id: true, name: true } } } } },
    }),
    db.doctorSchedule.findMany({ where: { doctorId, isActive: true } }),
    db.scheduleOverride.findUnique({ where: { doctorId_date: { doctorId, date } } }),
    db.appointment.findMany({
      where: {
        doctorId,
        appointmentDate: date,
        status: { in: ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED"] },
        ...(opts.excludeAppointmentId ? { id: { not: opts.excludeAppointmentId } } : {}),
      },
      select: { id: true, slotStart: true, slotEnd: true, tokenNumber: true, status: true },
    }),
  ]);
  return { doctor, weekly, override, appointments };
}

export function overrideToSpec(override: { type: OverrideType; startTime: string | null; endTime: string | null; slotMinutes: number | null; branchId: string } | null): OverrideSpec | null {
  if (!override) return null;
  return {
    type: override.type,
    startTime: override.startTime,
    endTime: override.endTime,
    slotMinutes: override.slotMinutes,
    branchId: override.branchId,
  };
}

export function generateSlotsForDoctorDay(
  date: string,
  weekly: { id: string; dayOfWeek: number; startTime: string; endTime: string; slotMinutes: number; isActive: boolean; branchId: string }[],
  override: OverrideSpec | null,
) {
  return generateSlots(date, weekly, override);
}

export function isTimeString(value: string): boolean {
  return isValidTimeString(value);
}

export function minutes(time: string): number {
  return timeToMinutes(time);
}
