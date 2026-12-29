import type { Prisma } from "@prisma/client";
import { prisma, runTransaction } from "../db";
import { AppError } from "../errors";
import { acquireLock } from "../locks";
import { nextMrn } from "../numbering";
import { buildDiff, recordAudit } from "../audit";
import { assertRole } from "../access";
import { hashPassword } from "../password";
import type { Actor } from "../types";
import { ageFromDob, formatDate, formatDateTime, todayDhaka } from "@/lib/format";
import type { Gender } from "@/lib/constants";

type CreatePatientInput = {
  fullName: string;
  phone: string;
  email?: string | null;
  gender: Gender;
  dateOfBirth: string;
  bloodGroup?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  allergies?: string | null;
  branchId?: string | null;
};
type UpdatePatientInput = {
  fullName?: string;
  phone?: string;
  email?: string | null;
  gender?: Gender;
  dateOfBirth?: string;
  bloodGroup?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  allergies?: string | null;
  expectedVersion: number;
};
type RegisterInput = {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  gender: Gender;
  dateOfBirth: string;
  branchId: string;
  address?: string | null;
};

const money = (value: unknown) => Number(value);

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// List & search
// ---------------------------------------------------------------------------

export async function listPatients(
  actor: Actor,
  params: { q?: string; page?: number; limit?: number } = {},
) {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST"]);
  const q = params.q?.trim() ?? "";
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(50, Math.max(1, params.limit ?? 15));

  const where: Prisma.PatientWhereInput = q
    ? {
        OR: [
          { fullName: { contains: q, mode: "insensitive" } },
          { phone: { contains: q } },
          { mrn: { contains: q, mode: "insensitive" } },
        ],
      }
    : {};

  const [total, patients] = await Promise.all([
    prisma.patient.count({ where }),
    prisma.patient.findMany({
      where,
      orderBy: [{ fullName: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        registrationBranch: { select: { id: true, name: true } },
        _count: { select: { appointments: true, labOrders: true } },
      },
    }),
  ]);

  return {
    items: patients.map((p) => ({
      id: p.id,
      mrn: p.mrn,
      fullName: p.fullName,
      phone: p.phone,
      email: p.email,
      gender: p.gender,
      dateOfBirth: p.dateOfBirth,
      age: ageFromDob(p.dateOfBirth),
      bloodGroup: p.bloodGroup,
      branchName: p.registrationBranch.name,
      hasPortalAccount: Boolean(p.userId),
      appointmentsCount: p._count.appointments,
      labOrdersCount: p._count.labOrders,
    })),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

export async function getPatient(actor: Actor, id: string) {
  if (actor.role === "PATIENT" && actor.patientId !== id) {
    throw AppError.notFound("patient");
  }

  const patient = await prisma.patient.findUnique({
    where: { id },
    include: {
      registrationBranch: { select: { id: true, name: true, code: true } },
      user: { select: { id: true, email: true, isActive: true, lastLoginAt: true } },
      appointments: {
        orderBy: [{ appointmentDate: "desc" }, { slotStart: "desc" }],
        take: 10,
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
          branch: { select: { id: true, name: true } },
          invoice: { select: { id: true, invoiceNumber: true, status: true, total: true, paidAmount: true } },
        },
      },
      labOrders: {
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          items: { select: { testName: true } },
          doctor: { include: { user: { select: { fullName: true } } } },
          branch: { select: { id: true, name: true } },
        },
      },
      invoices: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, invoiceNumber: true, status: true, total: true, paidAmount: true, createdAt: true },
      },
    },
  });

  if (!patient) throw AppError.notFound("patient");

  const openInvoices = await prisma.invoice.findMany({
    where: { patientId: id, status: { not: "CANCELLED" } },
    select: { total: true, paidAmount: true },
  });
  const outstanding = openInvoices.reduce((sum, inv) => sum + Math.max(0, money(inv.total) - money(inv.paidAmount)), 0);

  return {
    id: patient.id,
    mrn: patient.mrn,
    fullName: patient.fullName,
    phone: patient.phone,
    email: patient.email,
    gender: patient.gender,
    dateOfBirth: patient.dateOfBirth,
    age: ageFromDob(patient.dateOfBirth),
    bloodGroup: patient.bloodGroup,
    address: patient.address,
    emergencyContactName: patient.emergencyContactName,
    emergencyContactPhone: patient.emergencyContactPhone,
    allergies: patient.allergies,
    registrationBranch: patient.registrationBranch,
    hasPortalAccount: Boolean(patient.userId),
    portalEmail: patient.user?.email ?? null,
    version: patient.version,
    createdAt: patient.createdAt,
    updatedAt: patient.updatedAt,
    outstandingBalance: Math.round(outstanding * 100) / 100,
    appointments: patient.appointments.map((a) => ({
      id: a.id,
      appointmentDate: a.appointmentDate,
      slotStart: a.slotStart,
      slotEnd: a.slotEnd,
      tokenNumber: a.tokenNumber,
      status: a.status,
      doctorName: a.doctor.user.fullName,
      doctorId: a.doctorId,
      branchName: a.branch.name,
      invoice: a.invoice
        ? {
            id: a.invoice.id,
            invoiceNumber: a.invoice.invoiceNumber,
            status: a.invoice.status,
            total: money(a.invoice.total),
            paidAmount: money(a.invoice.paidAmount),
          }
        : null,
    })),
    labOrders: patient.labOrders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      createdAt: o.createdAt,
      releasedAt: o.releasedAt,
      doctorName: o.doctor?.user.fullName ?? null,
      branchName: o.branch.name,
      tests: o.items.map((i) => i.testName),
    })),
    invoices: patient.invoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      status: inv.status,
      total: money(inv.total),
      paidAmount: money(inv.paidAmount),
      balanceDue: Math.round((money(inv.total) - money(inv.paidAmount)) * 100) / 100,
      createdAt: inv.createdAt,
    })),
  };
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export async function createPatient(actor: Actor, input: CreatePatientInput) {
  assertRole(actor.role, ["RECEPTIONIST", "ADMIN"]);

  return runTransaction(async (tx) => {
    let branchId: string | null;
    if (actor.role === "ADMIN") {
      branchId = input.branchId ?? actor.branchId ?? null;
      if (!branchId) {
        const firstBranch = await tx.branch.findFirst({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true } });
        branchId = firstBranch?.id ?? null;
      }
    } else {
      branchId = actor.branchId;
    }
    if (!branchId) throw AppError.unprocessable("Select a branch for patient registration.", "BRANCH_REQUIRED");
    const branch = await tx.branch.findUnique({ where: { id: branchId } });
    if (!branch) throw AppError.unprocessable("The selected branch does not exist.", "INVALID_BRANCH");

    // Serialise registrations for the same phone number.
    await acquireLock(tx, `patient-phone:${input.phone}`);
    const existing = await tx.patient.findUnique({
      where: { phone: input.phone },
      include: { registrationBranch: { select: { name: true } } },
    });
    if (existing) {
      throw AppError.conflict(
        `This phone number already belongs to ${existing.fullName} (${existing.mrn}, registered at ${existing.registrationBranch.name}). Patient records are shared across all branches — open the existing record instead of registering again.`,
        "PHONE_TAKEN",
        { patientId: existing.id, mrn: existing.mrn, fullName: existing.fullName },
      );
    }

    const mrn = await nextMrn(tx);
    const patient = await tx.patient.create({
      data: {
        mrn,
        fullName: input.fullName,
        phone: input.phone,
        email: input.email,
        gender: input.gender,
        dateOfBirth: input.dateOfBirth,
        bloodGroup: input.bloodGroup,
        address: input.address,
        emergencyContactName: input.emergencyContactName,
        emergencyContactPhone: input.emergencyContactPhone,
        allergies: input.allergies,
        registrationBranchId: branchId,
        createdById: actor.id,
      },
    });

    await recordAudit(tx, {
      actor,
      entityType: "Patient",
      entityId: patient.id,
      action: "CREATE",
      summary: `Registered patient ${patient.fullName} (${mrn}) at ${branch.name}`,
      branchId,
      ipAddress: actor.ip,
    });

    return { id: patient.id, mrn: patient.mrn, fullName: patient.fullName, version: patient.version };
  });
}

// ---------------------------------------------------------------------------
// Update with optimistic locking
// ---------------------------------------------------------------------------

function snapshotForConflict(patient: {
  fullName: string;
  phone: string;
  email: string | null;
  gender: string;
  dateOfBirth: string;
  bloodGroup: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  allergies: string | null;
}) {
  return {
    fullName: patient.fullName,
    phone: patient.phone,
    email: patient.email,
    gender: patient.gender,
    dateOfBirth: patient.dateOfBirth,
    bloodGroup: patient.bloodGroup,
    address: patient.address,
    emergencyContactName: patient.emergencyContactName,
    emergencyContactPhone: patient.emergencyContactPhone,
    allergies: patient.allergies,
  };
}

export async function updatePatient(actor: Actor, id: string, input: UpdatePatientInput) {
  assertRole(actor.role, ["RECEPTIONIST", "ADMIN"]);

  await runTransaction(async (tx) => {
    await acquireLock(tx, `patient:${id}`);
    const existing = await tx.patient.findUnique({ where: { id } });
    if (!existing) throw AppError.notFound("patient");

    if (existing.version !== input.expectedVersion) {
      const lastEdit = await tx.auditLog.findFirst({
        where: { entityType: "Patient", entityId: id, action: "UPDATE" },
        orderBy: { createdAt: "desc" },
      });
      throw AppError.conflict(
        `This patient record was changed by ${lastEdit?.actorName ?? "another staff member"} (${formatDateTime(lastEdit?.createdAt ?? existing.updatedAt)}). Review the latest details below and re-apply only your intended changes.`,
        "VERSION_CONFLICT",
        {
          currentVersion: existing.version,
          lastEditedBy: lastEdit?.actorName ?? null,
          lastEditedAt: (lastEdit?.createdAt ?? existing.updatedAt).toISOString(),
          latest: snapshotForConflict(existing),
        },
      );
    }

    const { expectedVersion: _expectedVersion, ...fields } = input;
    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) continue;
      if ((existing as Record<string, unknown>)[key] !== value) changes[key] = value;
    }

    if (Object.keys(changes).length === 0) return;

    if (typeof changes.phone === "string" && changes.phone !== existing.phone) {
      await acquireLock(tx, `patient-phone:${changes.phone}`);
      const duplicate = await tx.patient.findUnique({ where: { phone: changes.phone } });
      if (duplicate) {
        throw AppError.conflict(
          `That phone number already belongs to ${duplicate.fullName} (${duplicate.mrn}).`,
          "PHONE_TAKEN",
        );
      }
    }

    const diff = buildDiff(existing as unknown as Record<string, unknown>, changes);
    const updated = await tx.patient.update({
      where: { id },
      data: { ...changes, version: { increment: 1 } },
    });

    await recordAudit(tx, {
      actor,
      entityType: "Patient",
      entityId: id,
      action: "UPDATE",
      summary: `Updated patient ${updated.fullName} (${updated.mrn}): ${Object.keys(diff).join(", ")}`,
      branchId: existing.registrationBranchId,
      diff,
      ipAddress: actor.ip,
    });
  });

  return getPatient(actor, id);
}

/** Snapshot of the latest data after a version conflict (used to authorise the response). */
export async function getPatientVersionSnapshot(id: string) {
  const patient = await prisma.patient.findUnique({ where: { id } });
  if (!patient) return null;
  return { version: patient.version, updatedAt: patient.updatedAt.toISOString(), ...snapshotForConflict(patient) };
}

// ---------------------------------------------------------------------------
// Patient portal self-registration (links to an existing record when possible)
// ---------------------------------------------------------------------------

export async function registerPatientAccount(input: RegisterInput) {
  return runTransaction(async (tx) => {
    await acquireLock(tx, `register-email:${input.email}`);
    const emailTaken = await tx.user.findUnique({ where: { email: input.email } });
    if (emailTaken) {
      throw AppError.conflict("An account with this email already exists. Please sign in instead.", "EMAIL_TAKEN");
    }

    const branch = await tx.branch.findUnique({ where: { id: input.branchId } });
    if (!branch || !branch.isActive) {
      throw AppError.unprocessable("The selected branch is not available.", "INVALID_BRANCH");
    }

    const passwordHash = await hashPassword(input.password);

    await acquireLock(tx, `patient-phone:${input.phone}`);
    const existing = await tx.patient.findUnique({ where: { phone: input.phone } });

    if (existing) {
      if (existing.userId) {
        throw AppError.conflict(
          "This phone number is already linked to a portal account. Please sign in instead.",
          "PHONE_TAKEN",
        );
      }
      if (normalizeName(existing.fullName) !== normalizeName(input.fullName)) {
        throw AppError.conflict(
          "A patient record with this phone number already exists at our centre under a different name. Please visit reception with an ID to link your portal account.",
          "RECORD_EXISTS",
        );
      }
      const user = await tx.user.create({
        data: { email: input.email, passwordHash, fullName: input.fullName, phone: input.phone, role: "PATIENT" },
      });
      await tx.patient.update({
        where: { id: existing.id },
        data: { userId: user.id, email: existing.email ?? input.email, version: { increment: 1 } },
      });
      await recordAudit(tx, {
        actor: { id: user.id, fullName: input.fullName, role: "PATIENT", branchId: null },
        entityType: "Patient",
        entityId: existing.id,
        action: "PORTAL_LINKED",
        summary: `Existing patient record ${existing.mrn} linked to a new portal account (${input.email})`,
        branchId: existing.registrationBranchId,
      });
      return { userId: user.id, patientId: existing.id, linked: true, fullName: input.fullName, email: input.email };
    }

    const user = await tx.user.create({
      data: { email: input.email, passwordHash, fullName: input.fullName, phone: input.phone, role: "PATIENT" },
    });
    const mrn = await nextMrn(tx);
    const patient = await tx.patient.create({
      data: {
        mrn,
        userId: user.id,
        fullName: input.fullName,
        phone: input.phone,
        email: input.email,
        gender: input.gender,
        dateOfBirth: input.dateOfBirth,
        address: input.address,
        registrationBranchId: input.branchId,
      },
    });
    await recordAudit(tx, {
      actor: { id: user.id, fullName: input.fullName, role: "PATIENT", branchId: null },
      entityType: "Patient",
      entityId: patient.id,
      action: "SELF_REGISTERED",
      summary: `New patient ${mrn} self-registered via the portal at ${branch.name}`,
      branchId: input.branchId,
    });
    return { userId: user.id, patientId: patient.id, linked: false, fullName: input.fullName, email: input.email };
  });
}

/** Used by the patient portal to load the signed-in patient's own profile. */
export async function getOwnPatient(actor: Actor) {
  if (!actor.patientId) throw AppError.notFound("patient profile");
  return getPatient(actor, actor.patientId);
}

export function patientAgeLabel(dateOfBirth: string): string {
  return `${ageFromDob(dateOfBirth)} yrs · ${formatDate(dateOfBirth)} (${todayDhaka()})`;
}
