// Shared domain types, unions and display labels. Client-safe.

export const ROLES = ["ADMIN", "RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST", "PATIENT"] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES: Role[] = ["ADMIN", "RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST"];
export const CLINICAL_ROLES: Role[] = ["ADMIN", "RECEPTIONIST", "DOCTOR"];

export const GENDERS = ["MALE", "FEMALE", "OTHER"] as const;
export type Gender = (typeof GENDERS)[number];

export const APPOINTMENT_STATUSES = [
  "SCHEDULED",
  "CHECKED_IN",
  "IN_CONSULTATION",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "NEEDS_RESCHEDULE",
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Appointment statuses that still hold a doctor slot. */
export const ACTIVE_SLOT_STATUSES: AppointmentStatus[] = ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED"];

export const OVERRIDE_TYPES = ["DAY_OFF", "MODIFIED_HOURS"] as const;
export type OverrideType = (typeof OVERRIDE_TYPES)[number];

export const LAB_ORDER_STATUSES = [
  "ORDERED",
  "SAMPLE_COLLECTED",
  "IN_PROGRESS",
  "AWAITING_REVIEW",
  "RELEASED",
  "CANCELLED",
] as const;
export type LabOrderStatus = (typeof LAB_ORDER_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  "APPOINTMENT_BOOKED",
  "APPOINTMENT_CANCELLED",
  "APPOINTMENT_RESCHEDULED",
  "SCHEDULE_CHANGED",
  "QUEUE_TURN",
  "LAB_UPDATE",
  "REPORT_RELEASED",
  "PAYMENT_RECEIVED",
  "SYSTEM",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const RESULT_FLAGS = ["NORMAL", "LOW", "HIGH", "CRITICAL"] as const;
export type ResultFlag = (typeof RESULT_FLAGS)[number];

export const INVOICE_STATUSES = ["UNPAID", "PARTIALLY_PAID", "PAID", "CANCELLED"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_METHODS = ["CASH", "CARD", "BKASH", "NAGAD"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  branchId: string | null;
  branchName: string | null;
  doctorId: string | null;
  patientId: string | null;
}

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrator",
  RECEPTIONIST: "Receptionist",
  DOCTOR: "Doctor",
  LAB_TECHNICIAN: "Lab Technician",
  PATHOLOGIST: "Pathologist",
  PATIENT: "Patient",
};

export const ROLE_SHORT_LABELS: Record<Role, string> = {
  ADMIN: "Admin",
  RECEPTIONIST: "Reception",
  DOCTOR: "Doctor",
  LAB_TECHNICIAN: "Lab Tech",
  PATHOLOGIST: "Pathologist",
  PATIENT: "Patient",
};

export const GENDER_LABELS: Record<Gender, string> = {
  MALE: "Male",
  FEMALE: "Female",
  OTHER: "Other",
};

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  SCHEDULED: "Scheduled",
  CHECKED_IN: "Checked in",
  IN_CONSULTATION: "In consultation",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No show",
  NEEDS_RESCHEDULE: "Needs reschedule",
};

export const OVERRIDE_TYPE_LABELS: Record<OverrideType, string> = {
  DAY_OFF: "Day off",
  MODIFIED_HOURS: "Modified hours",
};

export const LAB_STATUS_LABELS: Record<LabOrderStatus, string> = {
  ORDERED: "Ordered",
  SAMPLE_COLLECTED: "Sample collected",
  IN_PROGRESS: "Processing",
  AWAITING_REVIEW: "Awaiting review",
  RELEASED: "Released",
  CANCELLED: "Cancelled",
};

export const RESULT_FLAG_LABELS: Record<ResultFlag, string> = {
  NORMAL: "Normal",
  LOW: "Low",
  HIGH: "High",
  CRITICAL: "Critical",
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  UNPAID: "Unpaid",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Cash",
  CARD: "Card",
  BKASH: "bKash",
  NAGAD: "Nagad",
};

/** Ordered lab workflow stages with descriptions for the timeline UI. */
export const LAB_WORKFLOW_STAGES: { status: LabOrderStatus; label: string; description: string }[] = [
  { status: "ORDERED", label: "Order placed", description: "Tests ordered; awaiting payment & sample collection" },
  { status: "SAMPLE_COLLECTED", label: "Sample collected", description: "Sample barcode issued and received by the lab" },
  { status: "IN_PROGRESS", label: "Processing", description: "Technician is running the test(s) and entering results" },
  { status: "AWAITING_REVIEW", label: "Awaiting review", description: "Results submitted for pathologist verification" },
  { status: "RELEASED", label: "Released", description: "Report verified by pathologist and shared with the patient" },
];

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export const DOCTOR_DESIGNATIONS = [
  "Medicine Specialist",
  "Cardiologist",
  "Gynecologist & Obstetrician",
  "Pediatrician",
  "ENT Specialist",
  "Orthopedic Surgeon",
  "Dermatologist",
  "Neurologist",
  "General Physician",
  "Pathologist",
] as const;

export const PAYMENT_REFERENCE_HINT: Record<PaymentMethod, string> = {
  CASH: "Not required for cash",
  CARD: "Last 4 digits / POS slip no.",
  BKASH: "bKash transaction ID (simulated)",
  NAGAD: "Nagad transaction ID (simulated)",
};
