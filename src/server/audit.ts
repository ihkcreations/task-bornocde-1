import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import type { Role } from "@/lib/constants";

export interface AuditActor {
  id: string | null;
  fullName: string;
  role: Role | null;
  branchId?: string | null;
}

export interface AuditEntryInput {
  actor: AuditActor;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
  branchId?: string | null;
  diff?: Record<string, { from: unknown; to: unknown }> | null;
  reason?: string | null;
  ipAddress?: string | null;
}

type Db = Tx | { auditLog: { create: (args: { data: Prisma.AuditLogUncheckedCreateInput }) => Promise<unknown> } };

/**
 * Appends an audit trail entry. Always pass the transaction client (`tx`) for
 * mutations so the trail commits atomically with the change it describes.
 */
export async function recordAudit(db: Db, input: AuditEntryInput): Promise<void> {
  const diff = input.diff && Object.keys(input.diff).length > 0 ? (input.diff as Prisma.InputJsonValue) : undefined;
  await db.auditLog.create({
    data: {
      actorId: input.actor.id,
      actorName: input.actor.fullName,
      actorRole: input.actor.role,
      branchId: input.branchId ?? input.actor.branchId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      summary: input.summary,
      diff,
      reason: input.reason ?? null,
      ipAddress: input.ipAddress ?? null,
    },
  });
}

/**
 * Builds a compact before/after diff containing only fields that actually changed.
 */
export function buildDiff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  fields?: (keyof T)[],
): Record<string, { from: unknown; to: unknown }> {
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  const keys = fields ?? (Object.keys(after) as (keyof T)[]);
  for (const key of keys) {
    if (!(key in after)) continue;
    const from = before[key];
    const to = after[key];
    if (from === to) continue;
    // Compare Date values by time; everything else with strict equality.
    if (from instanceof Date && to instanceof Date && from.getTime() === to.getTime()) continue;
    diff[String(key)] = { from: normalizeValue(from), to: normalizeValue(to) };
  }
  return diff;
}

function normalizeValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object" && "toNumber" in (value as Record<string, unknown>)) {
    return Number(value);
  }
  return value;
}
