import { z } from "zod";
import {
  APPOINTMENT_STATUSES,
  BLOOD_GROUPS,
  GENDERS,
  INVOICE_STATUSES,
  OVERRIDE_TYPES,
  PAYMENT_METHODS,
  RESULT_FLAGS,
  ROLES,
} from "./constants";
import { isValidDateString, isValidTimeString } from "./format";

// ---------------------------------------------------------------------------
// Primitive validators
// ---------------------------------------------------------------------------

export function normalizePhone(input: string): string {
  const trimmed = input.trim();
  const plus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  return `${plus ? "+" : ""}${digits}`;
}

export const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .email("Enter a valid email address.")
  .max(254)
  .transform((v) => v.toLowerCase());

export const phoneSchema = z
  .string()
  .trim()
  .min(1, "Phone number is required.")
  .refine((v) => {
    const digits = v.replace(/\D/g, "");
    return digits.length >= 10 && digits.length <= 15;
  }, "Enter a valid phone number (10–15 digits, e.g. 01712345678).")
  .transform(normalizePhone);

export const optionalPhoneSchema = z
  .union([z.literal(""), z.string().trim()])
  .optional()
  .transform((v) => (v ? v : undefined))
  .refine((v) => v === undefined || (v.replace(/\D/g, "").length >= 10 && v.replace(/\D/g, "").length <= 15), "Enter a valid phone number.")
  .transform((v) => (v ? normalizePhone(v) : undefined));

export const dateStringSchema = z
  .string()
  .trim()
  .refine((v) => isValidDateString(v), "Enter a valid date (YYYY-MM-DD).");

export const optionalDateStringSchema = z
  .union([z.literal(""), z.null(), z.string().trim()])
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isValidDateString(v), "Enter a valid date (YYYY-MM-DD).");

export const timeStringSchema = z
  .string()
  .trim()
  .refine((v) => isValidTimeString(v), "Enter a valid 24-hour time (HH:mm).");

export function passwordSchema() {
  return z
    .string()
    .min(8, "Password must be at least 8 characters long.")
    .max(128, "Password must be at most 128 characters long.")
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Password must contain at least one letter and one number.");
}

export const moneySchema = z
  .number({ invalid_type_error: "Enter a valid amount." })
  .finite("Enter a valid amount.")
  .min(0, "Amount cannot be negative.")
  .max(10_000_000, "Amount is too large.")
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "Amount can have at most 2 decimal places.");

export const positiveMoneySchema = moneySchema.refine((v) => v > 0, "Amount must be greater than zero.");

const trimmedOptional = (max: number) =>
  z
    .union([z.literal(""), z.null(), z.string().trim().max(max)])
    .optional()
    .transform((v) => (v ? v : null));

// Variants for PATCH bodies: an omitted field stays `undefined` (untouched),
// while an explicit empty string or null clears the value.
const optionalTrimmed = (max: number) =>
  z
    .union([z.literal(""), z.null(), z.string().trim().max(max)])
    .optional()
    .transform((v) => (v === undefined ? undefined : v ? v : null));

const optionalEmail = z
  .union([z.literal(""), z.null(), z.string().trim().email("Enter a valid email address.")])
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v.toLowerCase() : null));

const optionalBranchId = z
  .union([z.literal(""), z.null(), z.string()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

const optionalBloodGroup = z
  .union([z.literal(""), z.null(), z.enum(BLOOD_GROUPS)])
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required.").max(128),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema(),
  gender: z.enum(GENDERS, { errorMap: () => ({ message: "Select a gender." }) }),
  dateOfBirth: dateStringSchema.refine((v) => v <= new Date().toISOString().slice(0, 10), "Date of birth cannot be in the future."),
  branchId: z.string().min(1, "Select a branch."),
  address: trimmedOptional(300),
});

// ---------------------------------------------------------------------------
// Patients
// ---------------------------------------------------------------------------

const patientFields = {
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
  phone: phoneSchema,
  gender: z.enum(GENDERS, { errorMap: () => ({ message: "Select a gender." }) }),
  dateOfBirth: dateStringSchema.refine((v) => v <= new Date().toISOString().slice(0, 10), "Date of birth cannot be in the future."),
};

export const createPatientSchema = z.object({
  ...patientFields,
  email: optionalEmail,
  bloodGroup: optionalBloodGroup,
  address: trimmedOptional(300),
  emergencyContactName: trimmedOptional(100),
  emergencyContactPhone: optionalPhoneSchema,
  allergies: trimmedOptional(500),
  branchId: optionalBranchId,
});

export const updatePatientSchema = z.object({
  fullName: patientFields.fullName.optional(),
  phone: patientFields.phone.optional(),
  email: optionalEmail,
  gender: patientFields.gender.optional(),
  dateOfBirth: patientFields.dateOfBirth.optional(),
  bloodGroup: optionalBloodGroup,
  address: optionalTrimmed(300),
  emergencyContactName: optionalTrimmed(100),
  emergencyContactPhone: optionalPhoneSchema,
  allergies: optionalTrimmed(500),
  expectedVersion: z.number().int().min(1, "Record version is required."),
});

// ---------------------------------------------------------------------------
// Users & branches
// ---------------------------------------------------------------------------

export const staffRoles = ["ADMIN", "RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST"] as const;

export const createUserSchema = z
  .object({
    fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
    email: emailSchema,
    phone: optionalPhoneSchema,
    role: z.enum(staffRoles, { errorMap: () => ({ message: "Select a valid staff role." }) }),
    branchId: optionalBranchId,
    password: passwordSchema(),
    specialization: z.union([z.literal(""), z.null(), z.string().trim().max(100)]).optional(),
    qualifications: z.union([z.literal(""), z.null(), z.string().trim().max(200)]).optional(),
    consultationFee: z.number().min(0).max(100_000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role !== "ADMIN" && !data.branchId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["branchId"], message: "Branch is required for non-admin staff." });
    }
    if (data.role === "DOCTOR") {
      if (!data.specialization) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["specialization"], message: "Specialization is required for doctors." });
      }
      if (!data.qualifications) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["qualifications"], message: "Qualifications are required for doctors." });
      }
      if (data.consultationFee === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["consultationFee"], message: "Consultation fee is required for doctors." });
      }
    }
  });

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  phone: optionalPhoneSchema,
  branchId: optionalBranchId,
  isActive: z.boolean().optional(),
  password: z.union([z.literal(""), z.null(), passwordSchema()]).optional(),
});

export const createBranchSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Branch code must be at least 2 characters.")
    .max(20)
    .regex(/^[A-Za-z0-9-]+$/, "Branch code can contain letters, numbers and dashes only.")
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(3, "Branch name must be at least 3 characters.").max(120),
  address: z.string().trim().min(5, "Address is required.").max(300),
  phone: phoneSchema,
  email: z
    .union([z.literal(""), z.null(), z.string().trim().email("Enter a valid email address.")])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
});

export const updateBranchSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  address: z.string().trim().min(5).max(300).optional(),
  phone: phoneSchema.optional(),
  email: optionalEmail,
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Doctors & schedules
// ---------------------------------------------------------------------------

export const updateDoctorSchema = z.object({
  specialization: z.string().trim().min(2).max(100).optional(),
  qualifications: z.string().trim().min(2).max(200).optional(),
  consultationFee: z.number().min(0, "Fee cannot be negative.").max(100_000).optional(),
  bio: optionalTrimmed(600),
  isAcceptingAppointments: z.boolean().optional(),
});

export const createScheduleSchema = z.object({
  doctorId: z.string().min(1, "Select a doctor."),
  dayOfWeek: z.number().int().min(0, "Select a weekday.").max(6),
  startTime: timeStringSchema,
  endTime: timeStringSchema,
  slotMinutes: z.number().int().min(5, "Slots must be at least 5 minutes.").max(240, "Slots cannot exceed 240 minutes."),
});

export const updateScheduleSchema = z.object({
  startTime: timeStringSchema.optional(),
  endTime: timeStringSchema.optional(),
  slotMinutes: z.number().int().min(5).max(240).optional(),
  isActive: z.boolean().optional(),
});

export const scheduleOverrideSchema = z
  .object({
    doctorId: z.string().min(1, "Select a doctor."),
    date: dateStringSchema,
    type: z.enum(OVERRIDE_TYPES, { errorMap: () => ({ message: "Select a schedule change type." }) }),
    startTime: z.union([z.literal(""), z.null(), z.string()]).optional().transform((v) => (v ? v : null)),
    endTime: z.union([z.literal(""), z.null(), z.string()]).optional().transform((v) => (v ? v : null)),
    slotMinutes: z.number().int().min(5).max(240).nullable().optional(),
    reason: z.string().trim().min(3, "Please provide a short reason (at least 3 characters).").max(300),
  })
  .superRefine((data, ctx) => {
    if (data.type === "MODIFIED_HOURS") {
      if (!data.startTime || !isValidTimeString(data.startTime)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["startTime"], message: "Start time is required for modified hours." });
      }
      if (!data.endTime || !isValidTimeString(data.endTime)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endTime"], message: "End time is required for modified hours." });
      }
      if (data.startTime && data.endTime && isValidTimeString(data.startTime) && isValidTimeString(data.endTime)) {
        const [sh, sm] = data.startTime.split(":").map(Number);
        const [eh, em] = data.endTime.split(":").map(Number);
        if (eh * 60 + em <= sh * 60 + sm) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endTime"], message: "End time must be after start time." });
        }
      }
    }
  });

// ---------------------------------------------------------------------------
// Appointments & queue
// ---------------------------------------------------------------------------

export const bookAppointmentSchema = z.object({
  doctorId: z.string().min(1, "Select a doctor."),
  date: dateStringSchema,
  startTime: timeStringSchema,
  patientId: z.string().min(1).optional(),
  chiefComplaint: trimmedOptional(500),
});

export const rescheduleAppointmentSchema = z.object({
  date: dateStringSchema,
  startTime: timeStringSchema,
  reason: trimmedOptional(300),
});

export const cancelAppointmentSchema = z.object({
  reason: z.string().trim().min(2, "Please provide a reason (at least 2 characters).").max(300),
});

export const completeAppointmentSchema = z.object({
  consultationNotes: z.string().trim().min(3, "Consultation notes are required.").max(5000),
  diagnosis: trimmedOptional(1000),
  followUpDate: optionalDateStringSchema,
});

export const callNextSchema = z.object({
  doctorId: z.string().min(1, "Select a doctor."),
  date: dateStringSchema.optional(),
});

// ---------------------------------------------------------------------------
// Laboratory
// ---------------------------------------------------------------------------

export const createLabOrderSchema = z.object({
  patientId: z.string().min(1, "Select a patient."),
  labTestIds: z.array(z.string().min(1)).min(1, "Select at least one test.").max(30, "At most 30 tests per order."),
  appointmentId: z.union([z.literal(""), z.null(), z.string()]).optional().transform((v) => (v ? v : null)),
  branchId: z.union([z.literal(""), z.null(), z.string()]).optional().transform((v) => (v ? v : null)),
  notes: trimmedOptional(500),
});

export const labResultInputSchema = z.object({
  itemId: z.string().min(1),
  resultValue: z.string().trim().min(1, "Result value is required.").max(200),
  resultUnit: trimmedOptional(40),
  referenceRange: trimmedOptional(120),
  flag: z.union([z.literal(""), z.null(), z.enum(RESULT_FLAGS)]).optional().transform((v) => (v ? v : null)),
});

export const labTransitionSchema = z.object({
  action: z.enum(["COLLECT_SAMPLE", "START_PROCESSING", "SUBMIT_RESULTS", "RELEASE", "REJECT", "CANCEL"]),
  version: z.number().int().min(1, "Order version is required."),
  results: z.array(labResultInputSchema).max(50).optional(),
  reviewNote: trimmedOptional(1000),
  rejectionReason: trimmedOptional(1000),
  reason: trimmedOptional(300),
});

export const createLabTestSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Code must be at least 2 characters.")
    .max(20)
    .regex(/^[A-Za-z0-9-]+$/, "Code can contain letters, numbers and dashes only.")
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2, "Test name is required.").max(120),
  category: z.string().trim().min(2, "Category is required.").max(60),
  sampleType: z.string().trim().min(2, "Sample type is required.").max(60),
  price: z.number().min(0, "Price cannot be negative.").max(100_000),
  turnaroundHours: z.number().int().min(1, "Turnaround must be at least 1 hour.").max(720),
  unit: trimmedOptional(40),
  referenceRange: trimmedOptional(200),
});

export const updateLabTestSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  category: z.string().trim().min(2).max(60).optional(),
  sampleType: z.string().trim().min(2).max(60).optional(),
  price: z.number().min(0).max(100_000).optional(),
  turnaroundHours: z.number().int().min(1).max(720).optional(),
  unit: optionalTrimmed(40),
  referenceRange: optionalTrimmed(200),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------

export const paymentSchema = z.object({
  amount: positiveMoneySchema,
  method: z.enum(PAYMENT_METHODS, { errorMap: () => ({ message: "Select a payment method." }) }),
  reference: trimmedOptional(100),
  note: trimmedOptional(300),
});

export const refundSchema = z.object({
  amount: positiveMoneySchema,
  reason: z.string().trim().min(3, "Please provide a refund reason (at least 3 characters).").max(300),
  method: z.enum(PAYMENT_METHODS, { errorMap: () => ({ message: "Select a refund method." }) }),
});

export const discountSchema = z.object({
  discountAmount: moneySchema,
  reason: trimmedOptional(300),
});

export const cancelInvoiceSchema = z.object({
  reason: z.string().trim().min(3, "Please provide a cancellation reason (at least 3 characters).").max(300),
  refundMethod: z.union([z.literal(""), z.null(), z.enum(PAYMENT_METHODS)]).optional().transform((v) => (v ? v : null)),
});

// ---------------------------------------------------------------------------
// Query-string helpers
// ---------------------------------------------------------------------------

export const appointmentStatusFilterSchema = z.enum(APPOINTMENT_STATUSES);
export const invoiceStatusFilterSchema = z.enum(INVOICE_STATUSES);
export const roleFilterSchema = z.enum(ROLES);
export const flagSchema = z.enum(RESULT_FLAGS);
