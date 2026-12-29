import bcrypt from "bcryptjs";
import { prisma, runTransaction } from "../db";
import { AppError } from "../errors";
import { acquireLock } from "../locks";
import { buildDiff, recordAudit } from "../audit";
import { assertRole } from "../access";
import { hashPassword, passwordPolicyError, verifyPassword } from "../password";
import { toNum } from "./serializers";
import type { Actor } from "../types";
import type { Role, SessionUser } from "@/lib/constants";
import { ROLE_LABELS } from "@/lib/constants";
import { formatTime } from "@/lib/format";
import type { z } from "zod";
import type { createBranchSchema, createUserSchema, updateBranchSchema, updateUserSchema } from "@/lib/schemas";

type CreateStaffInput = z.infer<typeof createUserSchema>;
type UpdateStaffInput = z.infer<typeof updateUserSchema>;
type CreateBranchInput = z.infer<typeof createBranchSchema>;
type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
// Used to equalise response time when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync("timing-equalisation-only", 10);

export interface LoginMeta {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Verifies credentials with progressive lockout after repeated failures.
 * Returns the session-shaped user; the route is responsible for creating the
 * session token and setting the cookie.
 */
export async function loginWithPassword(
  input: { email: string; password: string },
  meta: LoginMeta = {},
): Promise<SessionUser> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: {
      branch: { select: { id: true, name: true } },
      doctorProfile: { select: { id: true } },
      patient: { select: { id: true } },
    },
  });

  if (!user) {
    await verifyPassword(input.password, DUMMY_HASH).catch(() => false);
    throw AppError.unauthorized("Invalid email or password.");
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
    const minutes = Math.max(1, Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000));
    throw new AppError(
      423,
      "ACCOUNT_LOCKED",
      `Too many failed sign-in attempts. This account is temporarily locked — try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    );
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    const attempts = user.failedLoginAttempts + 1;
    const shouldLock = attempts >= MAX_FAILED_ATTEMPTS;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: shouldLock ? 0 : attempts,
        lockedUntil: shouldLock ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null,
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        branchId: user.branchId,
        entityType: "User",
        entityId: user.id,
        action: "LOGIN_FAILED",
        summary: shouldLock
          ? `Failed sign-in (wrong password) — account locked for ${LOCK_MINUTES} minutes`
          : `Failed sign-in (wrong password) — attempt ${attempts} of ${MAX_FAILED_ATTEMPTS}`,
        ipAddress: meta.ip ?? null,
      },
    });
    if (shouldLock) {
      throw new AppError(
        423,
        "ACCOUNT_LOCKED",
        `Invalid email or password. Too many failed attempts — the account is locked for ${LOCK_MINUTES} minutes.`,
      );
    }
    const left = MAX_FAILED_ATTEMPTS - attempts;
    throw AppError.unauthorized(
      `Invalid email or password.${left <= 2 ? ` ${left} attempt${left === 1 ? "" : "s"} left before a temporary lock.` : ""}`,
    );
  }

  if (!user.isActive) {
    throw AppError.forbidden("This account has been deactivated. Please contact an administrator.");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now },
  });
  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      branchId: user.branchId,
      entityType: "User",
      entityId: user.id,
      action: "LOGIN",
      summary: "Signed in",
      ipAddress: meta.ip ?? null,
    },
  });

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role as Role,
    branchId: user.branchId,
    branchName: user.branch?.name ?? null,
    doctorId: user.doctorProfile?.id ?? null,
    patientId: user.patient?.id ?? null,
  };
}

// ---------------------------------------------------------------------------
// Staff accounts (admin only)
// ---------------------------------------------------------------------------

export async function listStaff(actor: Actor) {
  assertRole(actor.role, ["ADMIN"]);
  const users = await prisma.user.findMany({
    where: { role: { not: "PATIENT" } },
    include: {
      branch: { select: { id: true, name: true } },
      doctorProfile: { select: { id: true, specialization: true, consultationFee: true, isAcceptingAppointments: true } },
    },
    orderBy: [{ role: "asc" }, { fullName: "asc" }],
  });
  return users.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    phone: u.phone,
    role: u.role as Role,
    roleLabel: ROLE_LABELS[u.role as Role],
    isActive: u.isActive,
    branchId: u.branchId,
    branchName: u.branch?.name ?? null,
    lastLoginAt: u.lastLoginAt,
    lockedUntil: u.lockedUntil,
    createdAt: u.createdAt,
    doctorId: u.doctorProfile?.id ?? null,
    specialization: u.doctorProfile?.specialization ?? null,
    consultationFee: u.doctorProfile ? toNum(u.doctorProfile.consultationFee) : null,
  }));
}

export async function createStaff(actor: Actor, input: CreateStaffInput) {
  assertRole(actor.role, ["ADMIN"]);

  const userId = await runTransaction(async (tx) => {
    await acquireLock(tx, `register-email:${input.email}`);
    const existing = await tx.user.findUnique({ where: { email: input.email } });
    if (existing) throw AppError.conflict("An account with this email already exists.", "EMAIL_TAKEN");

    let branchName: string | null = null;
    if (input.branchId) {
      const branch = await tx.branch.findUnique({ where: { id: input.branchId } });
      if (!branch) throw AppError.unprocessable("The selected branch does not exist.", "INVALID_BRANCH");
      branchName = branch.name;
    }

    const passwordHash = await hashPassword(input.password);
    const user = await tx.user.create({
      data: {
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone,
        role: input.role,
        branchId: input.branchId,
      },
    });

    if (input.role === "DOCTOR") {
      await tx.doctorProfile.create({
        data: {
          userId: user.id,
          specialization: input.specialization!,
          qualifications: input.qualifications!,
          consultationFee: input.consultationFee!,
        },
      });
    }

    await recordAudit(tx, {
      actor,
      entityType: "User",
      entityId: user.id,
      action: "CREATE",
      summary: `Created ${ROLE_LABELS[input.role]} account for ${input.fullName} (${input.email})${branchName ? ` at ${branchName}` : ""}`,
      branchId: input.branchId,
      ipAddress: actor.ip,
    });

    return user.id;
  });

  const all = await listStaff(actor);
  return all.find((u) => u.id === userId) ?? null;
}

export async function updateStaff(actor: Actor, id: string, input: UpdateStaffInput) {
  assertRole(actor.role, ["ADMIN"]);

  await runTransaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { id } });
    if (!existing || existing.role === "PATIENT") throw AppError.notFound("staff account");

    if (id === actor.id && input.isActive === false) {
      throw AppError.unprocessable("You cannot deactivate your own account.", "SELF_DEACTIVATION");
    }

    const changes: Record<string, unknown> = {};
    if (input.fullName !== undefined && input.fullName !== existing.fullName) changes.fullName = input.fullName;
    if (input.phone !== undefined && input.phone !== existing.phone) changes.phone = input.phone ?? null;

    if (input.branchId !== undefined && input.branchId !== existing.branchId) {
      if (existing.role !== "ADMIN" && !input.branchId) {
        throw AppError.unprocessable("Branch is required for non-admin staff.", "BRANCH_REQUIRED");
      }
      if (input.branchId) {
        const branch = await tx.branch.findUnique({ where: { id: input.branchId } });
        if (!branch) throw AppError.unprocessable("The selected branch does not exist.", "INVALID_BRANCH");
      }
      changes.branchId = input.branchId;
    }

    if (input.isActive !== undefined && input.isActive !== existing.isActive) {
      changes.isActive = input.isActive;
    }

    let passwordChanged = false;
    if (input.password) {
      const policyError = passwordPolicyError(input.password);
      if (policyError) throw AppError.unprocessable(policyError, "WEAK_PASSWORD");
      changes.passwordHash = await hashPassword(input.password);
      passwordChanged = true;
    }

    if (Object.keys(changes).length === 0) return;

    const diff = buildDiff(
      { fullName: existing.fullName, phone: existing.phone, branchId: existing.branchId, isActive: existing.isActive } as Record<string, unknown>,
      Object.fromEntries(Object.entries(changes).filter(([k]) => k !== "passwordHash")),
    );

    await tx.user.update({ where: { id }, data: changes });

    if (passwordChanged || input.isActive === false) {
      // Revoke every active session on password reset or deactivation.
      await tx.session.deleteMany({ where: { userId: id } });
    }

    const notes: string[] = [];
    if (passwordChanged) notes.push("password reset");
    if (input.isActive === false) notes.push("sessions revoked");
    await recordAudit(tx, {
      actor,
      entityType: "User",
      entityId: id,
      action: "UPDATE",
      summary: `Updated ${ROLE_LABELS[existing.role as Role]} account ${existing.fullName}: ${[...Object.keys(diff), ...notes].join(", ") || "no visible changes"}`,
      branchId: (changes.branchId as string | undefined) ?? existing.branchId,
      diff,
      ipAddress: actor.ip,
    });
  });
}

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

export async function listBranches(opts: { includeInactive?: boolean } = {}) {
  return prisma.branch.findMany({
    where: opts.includeInactive ? {} : { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, code: true, name: true, address: true, phone: true, email: true, isActive: true },
  });
}

export async function createBranch(actor: Actor, input: CreateBranchInput) {
  assertRole(actor.role, ["ADMIN"]);
  return runTransaction(async (tx) => {
    const existing = await tx.branch.findUnique({ where: { code: input.code } });
    if (existing) throw AppError.conflict(`A branch with code ${input.code} already exists.`, "BRANCH_CODE_TAKEN");
    const branch = await tx.branch.create({ data: input });
    await recordAudit(tx, {
      actor,
      entityType: "Branch",
      entityId: branch.id,
      action: "CREATE",
      summary: `Created branch ${branch.name} (${branch.code})`,
      branchId: branch.id,
      ipAddress: actor.ip,
    });
    return { id: branch.id, code: branch.code, name: branch.name, address: branch.address, phone: branch.phone, email: branch.email, isActive: branch.isActive };
  });
}

export async function updateBranch(actor: Actor, id: string, input: UpdateBranchInput) {
  assertRole(actor.role, ["ADMIN"]);
  return runTransaction(async (tx) => {
    const existing = await tx.branch.findUnique({ where: { id } });
    if (!existing) throw AppError.notFound("branch");

    if (input.isActive === false && existing.isActive) {
      const [activeStaff, todayAppointments] = await Promise.all([
        tx.user.count({ where: { branchId: id, isActive: true } }),
        tx.appointment.count({
          where: { branchId: id, appointmentDate: { gte: new Date().toISOString().slice(0, 10) }, status: { in: ["SCHEDULED", "CHECKED_IN"] } },
        }),
      ]);
      if (activeStaff > 0 || todayAppointments > 0) {
        throw AppError.conflict(
          `This branch still has ${activeStaff} active staff account${activeStaff === 1 ? "" : "s"} and ${todayAppointments} upcoming appointment${todayAppointments === 1 ? "" : "s"}. Reassign staff and appointments before deactivating it.`,
          "BRANCH_IN_USE",
        );
      }
    }

    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value === undefined) continue;
      if ((existing as Record<string, unknown>)[key] !== value) changes[key] = value;
    }
    if (Object.keys(changes).length === 0) return existing;

    const diff = buildDiff(existing as unknown as Record<string, unknown>, changes);
    const updated = await tx.branch.update({ where: { id }, data: changes });
    await recordAudit(tx, {
      actor,
      entityType: "Branch",
      entityId: id,
      action: "UPDATE",
      summary: `Updated branch ${updated.name} (${updated.code}): ${Object.keys(diff).join(", ")}`,
      branchId: id,
      diff,
      ipAddress: actor.ip,
    });
    return updated;
  });
}

export function lockoutMessage(lockedUntil: Date): string {
  return `Account locked until ${formatTime(lockedUntil)}`;
}
