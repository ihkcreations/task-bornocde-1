import { describe, expect, it } from "vitest";
import {
  addDays,
  ageFromDob,
  dayOfWeek,
  dhakaInstant,
  formatDate,
  formatDuration,
  formatMoney,
  formatSlotRange,
  formatTime,
  isValidDateString,
  isValidTimeString,
  minutesToTime,
  timeToMinutes,
  todayDhaka,
  toDhakaParts,
} from "@/lib/format";
import { assertBranchAccess, resolveBranchScope } from "@/server/access";
import { AppError } from "@/server/errors";
import { updatePatientSchema, scheduleOverrideSchema, registerSchema, paymentSchema, normalizePhone } from "@/lib/schemas";

describe("Dhaka date & time helpers", () => {
  it("converts instants to Dhaka calendar parts (UTC+6)", () => {
    const parts = toDhakaParts("2026-12-29T20:30:00.000Z"); // 02:30 next day in Dhaka
    expect(parts).toMatchObject({ year: 2026, month: 12, day: 30, hour: 2, minute: 30, weekday: 3 });
  });

  it("computes today's date in Dhaka around midnight", () => {
    expect(todayDhaka(new Date("2026-12-29T17:59:00.000Z"))).toBe("2026-12-29");
    expect(todayDhaka(new Date("2026-12-29T18:00:00.000Z"))).toBe("2026-12-30");
  });

  it("converts Dhaka clock times to UTC instants and back", () => {
    expect(dhakaInstant("2026-12-29", "09:00").toISOString()).toBe("2026-12-29T03:00:00.000Z");
    expect(formatTime("2026-12-29T03:00:00.000Z")).toBe("9:00 AM");
    expect(formatTime("2026-12-29T16:45:00.000Z")).toBe("10:45 PM");
  });

  it("formats slots, merging identical meridiem", () => {
    expect(formatSlotRange(dhakaInstant("2026-12-29", "09:00"), dhakaInstant("2026-12-29", "09:20"))).toBe("9:00 – 9:20 AM");
    expect(formatSlotRange(dhakaInstant("2026-12-29", "11:50"), dhakaInstant("2026-12-29", "12:10"))).toBe("11:50 AM – 12:10 PM");
  });

  it("does time math without wrapping past midnight", () => {
    expect(timeToMinutes("09:45")).toBe(585);
    expect(minutesToTime(585)).toBe("09:45");
    expect(minutesToTime(1440 + 60)).toBe("01:00");
  });

  it("validates calendar dates and times", () => {
    expect(isValidDateString("2026-02-28")).toBe(true);
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("29-12-2026")).toBe(false);
    expect(isValidTimeString("23:59")).toBe(true);
    expect(isValidTimeString("24:00")).toBe(false);
    expect(isValidTimeString("9:00")).toBe(false);
  });

  it("adds days across year boundaries and computes weekday", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(dayOfWeek("2026-12-29")).toBe(2);
  });

  it("formats dates in the clinic's style", () => {
    expect(formatDate("2026-12-29")).toBe("29 Dec 2026");
    expect(formatDate("2026-12-29", "weekday")).toBe("Tue, 29 Dec 2026");
    expect(formatDate("2026-12-29", "long")).toBe("Tuesday, 29 December 2026");
    expect(formatDate(null)).toBe("—");
  });

  it("formats money in BDT with optional paisa", () => {
    expect(formatMoney(1250)).toBe("৳1,250");
    expect(formatMoney(1250.5)).toBe("৳1,250.50");
    expect(formatMoney("1000", { exact: true })).toBe("৳1,000.00");
    expect(formatMoney(null)).toBe("৳0");
  });

  it("formats durations and computes age from date of birth", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(80)).toBe("1 hr 20 min");
    expect(formatDuration(120)).toBe("2 hr");
    expect(ageFromDob("1990-12-30", "2026-12-29")).toBe(35);
    expect(ageFromDob("1990-12-29", "2026-12-29")).toBe(36);
  });
});

describe("validation schemas", () => {
  it("normalises phone numbers", () => {
    expect(normalizePhone("01712-345678")).toBe("01712345678");
    expect(normalizePhone("+880 1712 345678")).toBe("+8801712345678");
  });

  it("keeps omitted fields undefined in partial patient updates", () => {
    const parsed = updatePatientSchema.parse({ expectedVersion: 2, fullName: "New Name" });
    expect(parsed.fullName).toBe("New Name");
    expect(parsed.email).toBeUndefined();
    expect(parsed.bloodGroup).toBeUndefined();
    expect(parsed.address).toBeUndefined();
    expect(parsed.phone).toBeUndefined();
  });

  it("clears fields when an empty string or null is explicitly sent", () => {
    const parsed = updatePatientSchema.parse({ expectedVersion: 2, email: "", bloodGroup: null, allergies: "" });
    expect(parsed.email).toBeNull();
    expect(parsed.bloodGroup).toBeNull();
    expect(parsed.allergies).toBeNull();
  });

  it("validates patient registration inputs", () => {
    const result = registerSchema.safeParse({ fullName: "A", email: "not-an-email", phone: "123", password: "short", gender: "MALE", dateOfBirth: "2030-01-01", branchId: "" });
    expect(result.success).toBe(false);
    const ok = registerSchema.safeParse({ fullName: "Rahim Uddin", email: "RAHIM@Example.com", phone: "01712-345678", password: "Secret123", gender: "MALE", dateOfBirth: "1990-01-01", branchId: "br_uttara" });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.email).toBe("rahim@example.com");
      expect(ok.data.phone).toBe("01712345678");
    }
  });

  it("requires start/end times and a valid range for MODIFIED_HOURS overrides", () => {
    const missing = scheduleOverrideSchema.safeParse({ doctorId: "doc_arif", date: "2026-12-30", type: "MODIFIED_HOURS", reason: "Conference" });
    expect(missing.success).toBe(false);
    const badRange = scheduleOverrideSchema.safeParse({ doctorId: "doc_arif", date: "2026-12-30", type: "MODIFIED_HOURS", startTime: "13:00", endTime: "10:00", reason: "Conference" });
    expect(badRange.success).toBe(false);
    const dayOff = scheduleOverrideSchema.safeParse({ doctorId: "doc_arif", date: "2026-12-30", type: "DAY_OFF", reason: "Emergency leave" });
    expect(dayOff.success).toBe(true);
  });

  it("only accepts two-decimal positive payment amounts", () => {
    expect(paymentSchema.safeParse({ amount: 100, method: "CASH" }).success).toBe(true);
    expect(paymentSchema.safeParse({ amount: 0, method: "CASH" }).success).toBe(false);
    expect(paymentSchema.safeParse({ amount: 10.555, method: "CASH" }).success).toBe(false);
    expect(paymentSchema.safeParse({ amount: 10, method: "CRYPTO" }).success).toBe(false);
  });
});

describe("RBAC helpers", () => {
  const receptionist = { role: "RECEPTIONIST" as const, branchId: "br_uttara" };
  const admin = { role: "ADMIN" as const, branchId: null };

  it("lets staff access only their own branch, admins any branch", () => {
    expect(() => assertBranchAccess(receptionist, "br_uttara")).not.toThrow();
    expect(() => assertBranchAccess(receptionist, "br_dhanmondi")).toThrow(AppError);
    expect(() => assertBranchAccess(receptionist, null)).toThrow(AppError);
    expect(() => assertBranchAccess(admin, "br_dhanmondi")).not.toThrow();
    expect(() => assertBranchAccess(admin, null)).not.toThrow();
  });

  it("resolves list-query branch scopes", () => {
    expect(resolveBranchScope(admin, null)).toBeUndefined();
    expect(resolveBranchScope(admin, "br_banani")).toBe("br_banani");
    expect(resolveBranchScope(receptionist, "br_banani")).toBe("br_uttara");
    expect(resolveBranchScope({ role: "RECEPTIONIST", branchId: null }, "br_banani")).toBe("__no_branch__");
  });
});
