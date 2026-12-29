// Pure queue logic: waiting order, position and estimated consultation times.

import type { AppointmentStatus } from "@/lib/constants";

export interface QueueVisit {
  id: string;
  tokenNumber: number;
  status: AppointmentStatus;
  slotStart: Date | string;
  slotEnd: Date | string;
  checkedInAt?: Date | string | null;
  consultationStartedAt?: Date | string | null;
  completedAt?: Date | string | null;
}

export interface WaitingEstimate<T extends QueueVisit> {
  visit: T;
  position: number;
  estimatedStart: Date;
  estimatedWaitMinutes: number;
}

export interface QueueComputation<T extends QueueVisit> {
  current: T | null;
  waiting: WaitingEstimate<T>[];
  waitingCount: number;
  completedCount: number;
  avgConsultationMinutes: number;
  inProgressRemainingMinutes: number;
}

export const MIN_AVG_MINUTES = 5;
export const MAX_AVG_MINUTES = 90;
export const DEFAULT_SLOT_MINUTES = 20;

/**
 * Average actual consultation duration from completed visits. Ignores corrupt
 * timestamps (completed before started, or implausibly long sessions).
 */
export function averageConsultationMinutes(
  visits: { consultationStartedAt?: Date | string | null; completedAt?: Date | string | null }[],
): number | null {
  const durations: number[] = [];
  for (const v of visits) {
    if (!v.consultationStartedAt || !v.completedAt) continue;
    const start = new Date(v.consultationStartedAt).getTime();
    const end = new Date(v.completedAt).getTime();
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    const minutes = (end - start) / 60_000;
    if (minutes < 1 || minutes > 180) continue;
    durations.push(minutes);
  }
  if (durations.length === 0) return null;
  return Math.round(durations.reduce((sum, d) => sum + d, 0) / durations.length);
}

/**
 * Computes the live queue for a doctor's day.
 *
 * Ordering: checked-in patients are served in token order (booking order).
 * ETA: the current consultation is assumed to finish after the doctor's average
 * consultation duration. Each subsequent waiting patient is scheduled after
 * the previous estimate, but never before their own slot start. If the doctor
 * is running late, estimates collapse to "now" plus the average per patient.
 */
export function computeQueue<T extends QueueVisit>(
  visits: T[],
  opts: { now: Date; fallbackMinutes?: number; historicalAvgMinutes?: number | null },
): QueueComputation<T> {
  const nowMs = opts.now.getTime();
  const rawAvg = opts.historicalAvgMinutes ?? opts.fallbackMinutes ?? DEFAULT_SLOT_MINUTES;
  const avg = Math.min(MAX_AVG_MINUTES, Math.max(MIN_AVG_MINUTES, Math.round(rawAvg)));

  const current = visits.find((v) => v.status === "IN_CONSULTATION") ?? null;

  const waitingVisits = visits
    .filter((v) => v.status === "CHECKED_IN")
    .sort((a, b) => a.tokenNumber - b.tokenNumber || new Date(a.slotStart).getTime() - new Date(b.slotStart).getTime());

  let cursor = nowMs;
  let inProgressRemainingMinutes = 0;

  if (current && current.consultationStartedAt) {
    const startedMs = new Date(current.consultationStartedAt).getTime();
    const expectedEnd = startedMs + avg * 60_000;
    inProgressRemainingMinutes = Math.max(0, Math.round((expectedEnd - nowMs) / 60_000));
    cursor = Math.max(nowMs, expectedEnd);
  }

  const waiting: WaitingEstimate<T>[] = [];
  waitingVisits.forEach((visit, index) => {
    const slotMs = new Date(visit.slotStart).getTime();
    const estimatedMs = Math.max(cursor, slotMs);
    waiting.push({
      visit,
      position: index + 1,
      estimatedStart: new Date(estimatedMs),
      estimatedWaitMinutes: Math.max(0, Math.round((estimatedMs - nowMs) / 60_000)),
    });
    cursor = estimatedMs + avg * 60_000;
  });

  return {
    current,
    waiting,
    waitingCount: waiting.length,
    completedCount: visits.filter((v) => v.status === "COMPLETED").length,
    avgConsultationMinutes: avg,
    inProgressRemainingMinutes,
  };
}
