import { describe, expect, it } from "vitest";
import { averageConsultationMinutes, computeQueue, type QueueVisit } from "@/server/domain/queue";

const NOW = new Date("2026-12-29T05:00:00.000Z"); // 11:00 Dhaka
const at = (minutesFromNow: number) => new Date(NOW.getTime() + minutesFromNow * 60_000).toISOString();

function visit(partial: Partial<QueueVisit> & { id: string; tokenNumber: number; status: QueueVisit["status"] }): QueueVisit {
  return {
    slotStart: at(0),
    slotEnd: at(20),
    checkedInAt: at(-10),
    consultationStartedAt: null,
    completedAt: null,
    ...partial,
  };
}

describe("averageConsultationMinutes", () => {
  it("returns null when there is no usable data", () => {
    expect(averageConsultationMinutes([])).toBeNull();
    expect(averageConsultationMinutes([{ consultationStartedAt: null, completedAt: null }])).toBeNull();
  });

  it("averages plausible durations and ignores corrupt timestamps", () => {
    const avg = averageConsultationMinutes([
      { consultationStartedAt: at(-60), completedAt: at(-40) }, // 20 min
      { consultationStartedAt: at(-90), completedAt: at(-76) }, // 14 min
      { consultationStartedAt: at(-30), completedAt: at(-50) }, // negative → ignored
      { consultationStartedAt: at(-300), completedAt: at(-60) }, // 240 min → ignored
      { consultationStartedAt: at(-20), completedAt: at(-20) }, // 0 min → ignored
    ]);
    expect(avg).toBe(17);
  });
});

describe("computeQueue", () => {
  it("sorts checked-in patients by token number regardless of input order", () => {
    const result = computeQueue(
      [
        visit({ id: "b", tokenNumber: 4, status: "CHECKED_IN", slotStart: at(25), checkedInAt: at(-5) }),
        visit({ id: "a", tokenNumber: 2, status: "CHECKED_IN", slotStart: at(5), checkedInAt: at(-15) }),
        visit({ id: "c", tokenNumber: 3, status: "CHECKED_IN", slotStart: at(15), checkedInAt: at(-12) }),
      ],
      { now: NOW, historicalAvgMinutes: 15 },
    );
    expect(result.waiting.map((w) => w.visit.id)).toEqual(["a", "c", "b"]); // tokens 2, 3, 4
    expect(result.waiting.map((w) => w.position)).toEqual([1, 2, 3]);
    expect(result.current).toBeNull();
    expect(result.waitingCount).toBe(3);
  });

  it("estimates waiting patients after the current consultation finishes (respecting slot start)", () => {
    const result = computeQueue(
      [
        visit({ id: "now", tokenNumber: 1, status: "IN_CONSULTATION", consultationStartedAt: at(-10) }), // 5 min left with avg 15
        visit({ id: "next", tokenNumber: 2, status: "CHECKED_IN", slotStart: at(2) }), // max(11:05, 11:02) → 11:05
        visit({ id: "later", tokenNumber: 3, status: "CHECKED_IN", slotStart: at(40) }), // max(11:20, 11:40) → 11:40
      ],
      { now: NOW, historicalAvgMinutes: 15 },
    );
    expect(result.current?.id).toBe("now");
    expect(result.inProgressRemainingMinutes).toBe(5);
    expect(result.waiting[0].estimatedWaitMinutes).toBe(5);
    expect(result.waiting[1].estimatedWaitMinutes).toBe(40);
  });

  it("collapses estimates towards 'now' when the doctor is running late", () => {
    const result = computeQueue(
      [
        visit({ id: "now", tokenNumber: 1, status: "IN_CONSULTATION", consultationStartedAt: at(-30) }), // overdue
        visit({ id: "next", tokenNumber: 2, status: "CHECKED_IN", slotStart: at(-25) }),
        visit({ id: "after", tokenNumber: 3, status: "CHECKED_IN", slotStart: at(-15) }),
      ],
      { now: NOW, historicalAvgMinutes: 12 },
    );
    expect(result.inProgressRemainingMinutes).toBe(0);
    expect(result.waiting[0].estimatedWaitMinutes).toBe(0);
    expect(result.waiting[1].estimatedWaitMinutes).toBe(12);
  });

  it("clamps the average duration between 5 and 90 minutes and falls back to the slot length", () => {
    expect(computeQueue([], { now: NOW, fallbackMinutes: 20, historicalAvgMinutes: null }).avgConsultationMinutes).toBe(20);
    expect(computeQueue([], { now: NOW, historicalAvgMinutes: 1 }).avgConsultationMinutes).toBe(5);
    expect(computeQueue([], { now: NOW, historicalAvgMinutes: 400 }).avgConsultationMinutes).toBe(90);
  });

  it("counts completed visits and ignores cancelled/no-show/scheduled patients in the queue", () => {
    const result = computeQueue(
      [
        visit({ id: "done", tokenNumber: 1, status: "COMPLETED", completedAt: at(-20), consultationStartedAt: at(-35) }),
        visit({ id: "cancelled", tokenNumber: 2, status: "CANCELLED" }),
        visit({ id: "no-show", tokenNumber: 3, status: "NO_SHOW" }),
        visit({ id: "booked", tokenNumber: 4, status: "SCHEDULED" }),
        visit({ id: "waiting", tokenNumber: 5, status: "CHECKED_IN", slotStart: at(0) }),
      ],
      { now: NOW, historicalAvgMinutes: 20 },
    );
    expect(result.completedCount).toBe(1);
    expect(result.waitingCount).toBe(1);
    expect(result.waiting[0].visit.id).toBe("waiting");
    expect(result.waiting[0].estimatedWaitMinutes).toBe(0);
  });
});
