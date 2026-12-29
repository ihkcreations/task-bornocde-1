import type { NotificationType, Role } from "@/lib/constants";
import type { Tx } from "../db";
import { prisma } from "../db";

type Db = Tx | typeof prisma;

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body: string;
  link?: string | null;
}

/**
 * Creates in-app notifications for the given users. Notifications are written
 * with the same transaction client as the event that triggered them, so a
 * committed state change always has its notifications (and a rollback leaves
 * no orphaned notifications).
 *
 * Note: email/SMS delivery is simulated — every notification lands in the
 * recipient's in-app inbox (see README, "simulated integrations").
 */
export async function notifyUsers(db: Db, userIds: (string | null | undefined)[], input: NotifyInput): Promise<void> {
  const unique = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return;
  await db.notification.createMany({
    data: unique.map((userId) => ({
      userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link ?? null,
    })),
  });
}

/** Notifies every active user with a given role (optionally scoped to a branch). */
export async function notifyRole(db: Db, role: Role, branchId: string | null | undefined, input: NotifyInput): Promise<void> {
  const users = await db.user.findMany({
    where: { role, isActive: true, ...(branchId ? { branchId } : {}) },
    select: { id: true },
  });
  await notifyUsers(db, users.map((u) => u.id), input);
}

export async function notifyAdmins(db: Db, input: NotifyInput): Promise<void> {
  await notifyRole(db, "ADMIN", null, input);
}
