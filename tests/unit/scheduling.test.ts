import { describe, expect, it } from "vitest";
import {
  findAffectedAppointments,
  findOverlappingSession,
  generateSlots,
  isSlotWithinAvailability,
  isSlotWithinWindow,
  resolveWindowsForDate,
  sessionsOverlap,
  validateScheduleWindow,
  type WeeklyWindow,
} from "@/server/domain/scheduling";
import { addDays, dhakaInstant, dayOfWeek, todayDhaka } from "@/lib/format";

const DATE = "2026-12-29"; // Tuesday (dayOfWeek = 2)

const morning: WeeklyWindow = { id: "s1", dayOfWeek: 2, startTime: "09:00", endTime: "10:00", slotMinutes: 20, isActive: true, branchId: "br_a" };
const evening: WeeklyWindow = { id: "s2", dayOfWeek: 2, startTime: "17:00", endTime: "17:40", slotMinutes: 20, isActive: true, branchId: "br_a" };
const wednesday: WeeklyWindow = { id: "s3", dayOfWeek: 3, startTime: "09:00", endTime: "10:00", slotMinutes: 30, isActive: true, branchId: "br_a" };

describe("generateSlots", () => {
  it("creates the right number of slots with Dhaka-local instants", () => {
    const slots = generateSlots(DATE, [morning], null);
    expect(slots.map((s) => s.startTime)).toEqual(["09:00", "09:20", "09:40"]);
    expect(slots[0].slotStart.toISOString()).toBe("2026-12-29T03:00:00.000Z"); // 09:00 +06:00
    expect(slots[0].slotEnd.toISOString()).toBe("2026-12-29T03:20:00.000Z");
    expect(slots[2].slotEnd.toISOString()).toBe("2026-12-29T04:00:00.000Z");
  });

  it("ignores inactive sessions and other weekdays", () => {
    const slots = generateSlots(DATE, [{ ...morning, isActive: false }, wednesday], null);
    expect(slots).toEqual([]);
  });

  it("merges multiple sessions on the same day in chronological order", () => {
    const slots = generateSlots(DATE, [evening, morning], null);
    expect(slots.map((s) => s.startTime)).toEqual(["09:00", "09:20", "09:40", "17:00", "17:20"]);
  });

  it("only emits full slots that fit inside the session", () => {
    const windows: WeeklyWindow[] = [{ dayOfWeek: 2, startTime: "09:00", endTime: "09:50", slotMinutes: 20, isActive: true }];
    const slots = generateSlots(DATE, windows, null);
    expect(slots.map((s) => s.startTime)).toEqual(["09:00", "09:20"]); // 09:40–10:00 would overrun 09:50
  });

  it("replaces the regular schedule when a MODIFIED_HOURS override exists", () => {
    const slots = generateSlots(DATE, [morning], { type: "MODIFIED_HOURS", startTime: "11:00", endTime: "11:30", slotMinutes: 15, branchId: "br_a" });
    expect(slots.map((s) => s.startTime)).toEqual(["11:00", "11:15"]);
  });

  it("returns no slots for a DAY_OFF override even when sessions exist", () => {
    expect(generateSlots(DATE, [morning, evening], { type: "DAY_OFF" })).toEqual([]);
  });

  it("falls back to the weekly schedule when the override is null", () => {
    const slots = generateSlots(DATE, [morning], null);
    expect(slots).toHaveLength(3);
  });
});

describe("resolveWindowsForDate", () => {
  it("lists active sessions for the weekday", () => {
    expect(resolveWindowsForDate(DATE, [morning, wednesday], null)).toHaveLength(1);
  });

  it("uses the override window's branchId for MODIFIED_HOURS", () => {
    const windows = resolveWindowsForDate(DATE, [morning], { type: "MODIFIED_HOURS", startTime: "12:00", endTime: "13:00", slotMinutes: 30, branchId: "br_b" });
    expect(windows).toEqual([{ startTime: "12:00", endTime: "13:00", slotMinutes: 30, branchId: "br_b" }]);
  });
});

describe("validateScheduleWindow", () => {
  it("accepts a normal session", () => {
    expect(validateScheduleWindow("09:00", "13:00", 20)).toBeNull();
  });
  it("rejects end before start", () => {
    expect(validateScheduleWindow("13:00", "09:00", 20)).toMatch(/after start/i);
  });
  it("rejects a session shorter than one slot", () => {
    expect(validateScheduleWindow("09:00", "09:20", 30)).toMatch(/shorter than a single slot/i);
  });
  it("rejects invalid durations and formats", () => {
    expect(validateScheduleWindow("09:00", "10:00", 2)).toMatch(/between 5 and 240/);
    expect(validateScheduleWindow("25:00", "26:00", 20)).toMatch(/valid times/i);
  });
});

describe("overlap detection", () => {
  it("detects overlapping windows and allows touching ones", () => {
    expect(sessionsOverlap({ startTime: "09:00", endTime: "10:00" }, { startTime: "09:30", endTime: "10:30" })).toBe(true);
    expect(sessionsOverlap({ startTime: "09:00", endTime: "10:00" }, { startTime: "10:00", endTime: "11:00" })).toBe(false);
  });

  it("ignores the session being edited", () => {
    const existing = [{ id: "s1", startTime: "09:00", endTime: "10:00" }];
    expect(findOverlappingSession({ startTime: "09:00", endTime: "10:00" }, existing, "s1")).toBeNull();
    expect(findOverlappingSession({ startTime: "09:00", endTime: "10:00" }, existing)).toEqual(existing[0]);
  });
});

describe("slot validity and affected appointments", () => {
  const slot0900 = { slotStart: dhakaInstant(DATE, "09:00"), slotEnd: dhakaInstant(DATE, "09:20") };
  const slot0920 = { slotStart: dhakaInstant(DATE, "09:20"), slotEnd: dhakaInstant(DATE, "09:40") };
  const slot0940 = { slotStart: dhakaInstant(DATE, "09:40"), slotEnd: dhakaInstant(DATE, "10:00") };

  it("recognises a slot generated by the current schedule", () => {
    expect(isSlotWithinAvailability(slot0900.slotStart, slot0900.slotEnd, DATE, [morning], null)).toBe(true);
    expect(isSlotWithinAvailability(slot0920.slotStart, slot0920.slotEnd, DATE, [morning], null)).toBe(true);
  });

  it("invalidates slots when a day off is applied", () => {
    expect(isSlotWithinAvailability(slot0900.slotStart, slot0900.slotEnd, DATE, [morning], { type: "DAY_OFF" })).toBe(false);
  });

  it("invalidates slots that fall outside shortened hours", () => {
    const shortened = { type: "MODIFIED_HOURS" as const, startTime: "09:00", endTime: "09:40", slotMinutes: 20, branchId: "br_a" };
    expect(isSlotWithinAvailability(slot0900.slotStart, slot0900.slotEnd, DATE, [morning], shortened)).toBe(true);
    expect(isSlotWithinAvailability(slot0920.slotStart, slot0920.slotEnd, DATE, [morning], shortened)).toBe(true);
    expect(isSlotWithinAvailability(slot0940.slotStart, slot0940.slotEnd, DATE, [morning], shortened)).toBe(false);
  });

  it("invalidates everything when slot length changes (slots no longer align)", () => {
    const changed = { type: "MODIFIED_HOURS" as const, startTime: "09:00", endTime: "10:00", slotMinutes: 30, branchId: "br_a" };
    expect(isSlotWithinAvailability(slot0900.slotStart, slot0900.slotEnd, DATE, [morning], changed)).toBe(false);
  });

  it("checks a single window for weekly schedule edits", () => {
    expect(isSlotWithinWindow(slot0900.slotStart, slot0900.slotEnd, DATE, { startTime: "09:00", endTime: "10:00", slotMinutes: 20 })).toBe(true);
    expect(isSlotWithinWindow(slot0900.slotStart, slot0900.slotEnd, DATE, null)).toBe(false);
    expect(isSlotWithinWindow(slot0900.slotStart, slot0900.slotEnd, DATE, { startTime: "10:00", endTime: "11:00", slotMinutes: 20 })).toBe(false);
  });

  it("only flags SCHEDULED and CHECKED_IN appointments that no longer fit", () => {
    const appointments = [
      { id: "valid", slotStart: slot0900.slotStart, slotEnd: slot0900.slotEnd, status: "SCHEDULED" },
      { id: "moved", slotStart: slot0920.slotStart, slotEnd: slot0920.slotEnd, status: "SCHEDULED" },
      { id: "in-room", slotStart: slot0920.slotStart, slotEnd: slot0920.slotEnd, status: "IN_CONSULTATION" },
      { id: "done", slotStart: slot0920.slotStart, slotEnd: slot0920.slotEnd, status: "COMPLETED" },
      { id: "checked-in-outside", slotStart: slot0920.slotStart, slotEnd: slot0920.slotEnd, status: "CHECKED_IN" },
    ];
    const affected = findAffectedAppointments(appointments, (a) => a.id === "valid");
    expect(affected.map((a) => a.id)).toEqual(["moved", "checked-in-outside"]);
  });
});

describe("date helpers used by scheduling", () => {
  it("computes day of week from a calendar date without timezone drift", () => {
    expect(dayOfWeek("2026-12-29")).toBe(2); // Tuesday
    expect(dayOfWeek("2027-01-03")).toBe(0); // Sunday
  });

  it("adds days across month boundaries", () => {
    expect(addDays("2026-12-29", 3)).toBe("2027-01-01");
    expect(todayDhaka(new Date("2026-12-29T19:00:00Z"))).toBe("2026-12-30"); // 01:00 next day in Dhaka
  });
});
