// Shared, dependency-free date / time / money helpers.
// Safe to import from both client and server code.
//
// Business rule: every clinic operates in Asia/Dhaka (UTC+06:00, no daylight
// saving). Calendar dates ("YYYY-MM-DD") are clinic-local dates; instants are
// stored and transmitted as UTC ISO strings and displayed in Dhaka time.

export const CLINIC_TIMEZONE = "Asia/Dhaka";
export const CLINIC_UTC_OFFSET_MINUTES = 6 * 60;

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeString(value: string): boolean {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return false;
  return true;
}

/** Parses a "YYYY-MM-DD" calendar date into a UTC-midnight Date (for arithmetic only). */
export function parseDateOnly(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Shifts a calendar date by N days and returns "YYYY-MM-DD". */
export function addDays(dateStr: string, days: number): string {
  const d = parseDateOnly(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday for a calendar date. */
export function dayOfWeek(dateStr: string): number {
  return parseDateOnly(dateStr).getUTCDay();
}

export type DhakaParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
};

/** Breaks a UTC instant into Asia/Dhaka calendar/clock parts. */
export function toDhakaParts(input: Date | string = new Date()): DhakaParts {
  const d = typeof input === "string" ? new Date(input) : input;
  const shifted = new Date(d.getTime() + CLINIC_UTC_OFFSET_MINUTES * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    weekday: shifted.getUTCDay(),
  };
}

/** Today's calendar date in Dhaka as "YYYY-MM-DD". */
export function todayDhaka(now: Date = new Date()): string {
  const p = toDhakaParts(now);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Current time in Dhaka as "HH:mm". */
export function nowTimeDhaka(now: Date = new Date()): string {
  const p = toDhakaParts(now);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Converts a "HH:mm" clock time into minutes since midnight. */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** Converts a Dhaka calendar date + "HH:mm" clock time into the corresponding UTC instant. */
export function dhakaInstant(dateStr: string, time: string): Date {
  return new Date(`${dateStr}T${time}:00+06:00`);
}

/** Converts an instant into a Dhaka date + "HH:mm" time pair. */
export function instantToDhaka(instant: Date | string): { date: string; time: string } {
  const p = toDhakaParts(instant);
  return {
    date: `${p.year}-${pad2(p.month)}-${pad2(p.day)}`,
    time: `${pad2(p.hour)}:${pad2(p.minute)}`,
  };
}

// ---------------------------------------------------------------------------
// Display formatting
// ---------------------------------------------------------------------------

type DateStyle = "short" | "weekday" | "long";

/** Formats a "YYYY-MM-DD" calendar date, e.g. "29 Dec 2026", "Tue, 29 Dec 2026". */
export function formatDate(dateStr: string | null | undefined, style: DateStyle = "short"): string {
  if (!dateStr) return "—";
  const iso = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const base = `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
  if (style === "weekday") return `${WEEKDAYS_SHORT[wd]}, ${base}`;
  if (style === "long") return `${WEEKDAYS_LONG[wd]}, ${d} ${MONTHS_LONG[m - 1]} ${y}`;
  return base;
}

/** "10:20 AM" in Dhaka time. */
export function formatTime(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "—";
  const p = toDhakaParts(d);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${pad2(p.minute)} ${p.hour >= 12 ? "PM" : "AM"}`;
}

/** "29 Dec 2026, 10:20 AM" in Dhaka time. */
export function formatDateTime(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "—";
  const p = toDhakaParts(d);
  return `${p.day} ${MONTHS_SHORT[p.month - 1]} ${p.year}, ${formatTime(d)}`;
}

/** "10:20 AM – 10:40 AM" for an appointment slot. */
export function formatSlotRange(slotStart: string | Date, slotEnd?: string | Date | null): string {
  const start = formatTime(slotStart);
  if (!slotEnd) return start;
  const end = formatTime(slotEnd);
  const startMeridiem = start.slice(-2);
  const endMeridiem = end.slice(-2);
  return startMeridiem === endMeridiem ? `${start.slice(0, -3)} – ${end}` : `${start} – ${end}`;
}

/** "Saturday" */
export function weekdayName(day: number): string {
  return WEEKDAYS_LONG[((day % 7) + 7) % 7];
}

/** "Sat" */
export function weekdayShort(day: number): string {
  return WEEKDAYS_SHORT[((day % 7) + 7) % 7];
}

/** Minimal date label like "29 Dec" for charts. */
export function formatDateCompact(dateStr: string): string {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}

/** Formats a money amount in BDT, e.g. ৳1,250 or ৳1,250.50. */
export function formatMoney(value: number | string | null | undefined, opts: { exact?: boolean } = {}): string {
  if (value === null || value === undefined) return "৳0";
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) return "৳0";
  const negative = n < 0;
  const abs = Math.abs(n);
  const hasFraction = Math.round(abs * 100) % 100 !== 0;
  const formatted = abs.toLocaleString("en-US", {
    minimumFractionDigits: opts.exact || hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${negative ? "−" : ""}৳${formatted}`;
}

/** Compact money for stat cards: ৳12.5k when >= 10,000. */
export function formatMoneyCompact(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? Number(value) : (value ?? 0);
  if (!Number.isFinite(n)) return "৳0";
  if (Math.abs(n) >= 100_000) return `৳${(n / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })}k`;
  return formatMoney(n);
}

export function formatDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "—";
  const mins = Math.max(0, Math.round(minutes));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

/** Human friendly relative time, e.g. "just now", "4 min ago", "2 hr ago". */
export function relativeTime(input: string | Date | null | undefined, now: Date = new Date()): string {
  if (!input) return "";
  const d = typeof input === "string" ? new Date(input) : input;
  const diffMs = now.getTime() - d.getTime();
  const abs = Math.abs(diffMs);
  const suffix = diffMs >= 0 ? "ago" : "from now";
  if (abs < 45_000) return "just now";
  const mins = Math.round(abs / 60_000);
  if (mins < 60) return `${mins} min ${suffix}`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr ${suffix}`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ${suffix}`;
  return formatDate(toDhakaDateString(d));
}

export function toDhakaDateString(input: Date | string): string {
  const p = toDhakaParts(input);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Age in completed years from a "YYYY-MM-DD" date of birth. */
export function ageFromDob(dob: string, today: string = todayDhaka()): number {
  const [by, bm, bd] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return Math.max(0, age);
}

/** Formats a number of hours as "6.5 hrs" */
export function formatHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return "—";
  if (hours < 1) return `${Math.round(hours * 60)} min`;
  return `${hours.toFixed(1)} hrs`;
}
