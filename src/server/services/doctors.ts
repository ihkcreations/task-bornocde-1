import { prisma, runTransaction } from "../db";
import { AppError } from "../errors";
import { buildDiff, recordAudit } from "../audit";
import { assertRole } from "../access";
import type { Actor } from "../types";
import type { z } from "zod";
import type { updateDoctorSchema } from "@/lib/schemas";

type UpdateDoctorInput = z.infer<typeof updateDoctorSchema>;

type ScheduleRow = {
  id: string;
  doctorId: string;
  branchId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  isActive: boolean;
};

export function serializeSchedule(s: ScheduleRow) {
  return {
    id: s.id,
    doctorId: s.doctorId,
    branchId: s.branchId,
    dayOfWeek: s.dayOfWeek,
    startTime: s.startTime,
    endTime: s.endTime,
    slotMinutes: s.slotMinutes,
    isActive: s.isActive,
  };
}

type DoctorWithRelations = {
  id: string;
  userId: string;
  specialization: string;
  qualifications: string;
  consultationFee: unknown;
  bio: string | null;
  isAcceptingAppointments: boolean;
  user: {
    fullName: string;
    email: string;
    phone: string | null;
    isActive: boolean;
    branchId: string | null;
    branch: { id: string; name: string; code: string } | null;
  };
  schedules: ScheduleRow[];
};

export function serializeDoctor(d: DoctorWithRelations) {
  return {
    id: d.id,
    userId: d.userId,
    fullName: d.user.fullName,
    email: d.user.email,
    phone: d.user.phone,
    isActive: d.user.isActive,
    branchId: d.user.branchId,
    branchName: d.user.branch?.name ?? null,
    branchCode: d.user.branch?.code ?? null,
    specialization: d.specialization,
    qualifications: d.qualifications,
    consultationFee: Number(d.consultationFee),
    bio: d.bio,
    isAcceptingAppointments: d.isAcceptingAppointments,
    schedules: d.schedules.map(serializeSchedule),
  };
}

const doctorInclude = {
  user: { include: { branch: { select: { id: true, name: true, code: true } } } },
  schedules: { where: { isActive: true }, orderBy: [{ dayOfWeek: "asc" as const }, { startTime: "asc" as const }] },
};

export async function listDoctors(opts: { includeInactive?: boolean } = {}) {
  const profiles = await prisma.doctorProfile.findMany({
    where: opts.includeInactive ? {} : { user: { isActive: true } },
    include: doctorInclude,
    orderBy: { user: { fullName: "asc" } },
  });
  return profiles.map(serializeDoctor);
}

export async function getDoctorProfile(doctorId: string) {
  const profile = await prisma.doctorProfile.findUnique({ where: { id: doctorId }, include: doctorInclude });
  if (!profile) throw AppError.notFound("doctor");
  return serializeDoctor(profile);
}

export async function updateDoctorProfile(actor: Actor, doctorId: string, input: UpdateDoctorInput) {
  assertRole(actor.role, ["ADMIN"]);

  await runTransaction(async (tx) => {
    const existing = await tx.doctorProfile.findUnique({ where: { id: doctorId } });
    if (!existing) throw AppError.notFound("doctor");

    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value === undefined) continue;
      const current = (existing as Record<string, unknown>)[key];
      const currentComparable = current !== null && typeof current === "object" && "toNumber" in (current as object) ? Number(current) : current;
      if (currentComparable !== value) changes[key] = value;
    }

    if (Object.keys(changes).length === 0) return;

    const diff = buildDiff(existing as unknown as Record<string, unknown>, changes);
    await tx.doctorProfile.update({ where: { id: doctorId }, data: changes });
    await recordAudit(tx, {
      actor,
      entityType: "DoctorProfile",
      entityId: doctorId,
      action: "UPDATE",
      summary: `Updated doctor profile: ${Object.keys(diff).join(", ")}`,
      branchId: actor.branchId,
      diff,
      ipAddress: actor.ip,
    });
  });

  return getDoctorProfile(doctorId);
}
