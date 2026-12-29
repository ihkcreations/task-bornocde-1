// Client-side DTO types mirroring the API serializers. Keeps pages and
// components type-safe without importing server code into the browser bundle.

import type {
  AppointmentStatus,
  Gender,
  InvoiceStatus,
  LabOrderStatus,
  NotificationType,
  OverrideType,
  PaymentMethod,
  ResultFlag,
  Role,
} from "./constants";

export interface BranchItem {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string | null;
  isActive: boolean;
}

export interface ScheduleItem {
  id: string;
  doctorId: string;
  branchId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  isActive: boolean;
}

export interface OverrideItem {
  id: string;
  doctorId: string;
  branchId: string;
  date: string;
  type: OverrideType;
  startTime: string | null;
  endTime: string | null;
  slotMinutes: number | null;
  reason: string;
  createdById: string;
  createdByName: string | null;
  createdAt: string;
}

export interface DoctorItem {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
  specialization: string;
  qualifications: string;
  consultationFee: number;
  bio: string | null;
  isAcceptingAppointments: boolean;
  schedules: ScheduleItem[];
}

export interface ScheduleOverview {
  doctor: {
    id: string;
    fullName: string;
    specialization: string;
    branchId: string | null;
    branchName: string | null;
    isActive: boolean;
    consultationFee: number;
    isAcceptingAppointments: boolean;
  };
  schedules: ScheduleItem[];
  overrides: OverrideItem[];
}

export interface SlotItem {
  startTime: string;
  endTime: string;
  slotStart: string;
  slotEnd: string;
  branchId: string | null;
  available: boolean;
}

export interface AvailabilityResponse {
  doctor: {
    id: string;
    fullName: string;
    specialization: string;
    consultationFee: number;
    branchId: string | null;
    branchName: string | null;
    isAcceptingAppointments: boolean;
  };
  date: string;
  dayOfWeek: number;
  override: { type: OverrideType; startTime: string | null; endTime: string | null; reason: string } | null;
  slots: SlotItem[];
  availableCount: number;
}

export interface InvoiceSummary {
  id: string;
  invoiceNumber: string;
  status: InvoiceStatus;
  total: number;
  paidAmount: number;
  balanceDue: number;
}

export interface PatientRef {
  id: string;
  mrn: string;
  fullName: string;
  phone: string;
}

export interface PaymentItem {
  id: string;
  receiptNumber: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  paidAt: string;
  receivedBy: string;
}

export interface RefundItem {
  id: string;
  refundNumber: string;
  amount: number;
  reason: string;
  method: PaymentMethod;
  refundedAt: string;
  refundedBy: string;
}

export interface InvoiceLine {
  id: string;
  description: string;
  sourceType: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

/** Invoice shape embedded in appointment / lab order detail responses. */
export interface InvoiceEmbedded extends InvoiceSummary {
  subtotal: number;
  discountAmount: number;
  discountReason: string | null;
  refundedAmount: number;
  cancellationReason: string | null;
  createdAt: string;
  items: InvoiceLine[];
  payments: PaymentItem[];
  refunds: RefundItem[];
}

export interface InvoiceRow extends InvoiceSummary {
  subtotal: number;
  discountAmount: number;
  refundedAmount: number;
  createdAt: string;
  patient: PatientRef;
  branch: { id: string; name: string; code: string };
  appointment: { id: string; appointmentDate: string; doctorName: string } | null;
  labOrder: { id: string; orderNumber: string; status: LabOrderStatus } | null;
  sourceLabel: string;
  description: string;
  paymentsCount: number;
  refundsCount: number;
}

export interface InvoiceDetail extends InvoiceEmbedded {
  cancelledAt: string | null;
  cancelledBy: string | null;
  createdBy: string | null;
  version: number;
  updatedAt: string;
  patient: {
    id: string;
    mrn: string;
    fullName: string;
    phone: string;
    email: string | null;
    gender: Gender;
    dateOfBirth: string;
    bloodGroup: string | null;
    address: string | null;
  };
  branch: { id: string; name: string; code: string; address: string; phone: string };
  appointment: {
    id: string;
    appointmentDate: string;
    slotStart: string;
    tokenNumber: number;
    status: AppointmentStatus;
    doctorName: string;
    specialization: string;
  } | null;
  labOrder: { id: string; orderNumber: string; status: LabOrderStatus; doctorName: string | null; tests: string[] } | null;
}

export interface InvoiceListResponse {
  items: InvoiceRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: {
    invoiceCount: number;
    billed: number;
    collected: number;
    outstanding: number;
    refunded: number;
    discounts: number;
    statusCounts: Record<InvoiceStatus, number>;
  };
}

export interface AppointmentRow {
  id: string;
  appointmentDate: string;
  slotStart: string;
  slotEnd: string;
  tokenNumber: number;
  status: AppointmentStatus;
  chiefComplaint: string | null;
  needsRescheduleReason: string | null;
  checkedInAt: string | null;
  consultationStartedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  version: number;
  createdAt: string;
  patient: PatientRef;
  doctor: { id: string; fullName: string; specialization: string };
  branch: { id: string; name: string; code: string };
  invoice: InvoiceSummary | null;
  labOrdersCount: number;
}

export interface AppointmentDetail {
  id: string;
  appointmentDate: string;
  slotStart: string;
  slotEnd: string;
  tokenNumber: number;
  status: AppointmentStatus;
  chiefComplaint: string | null;
  needsRescheduleReason: string | null;
  checkedInAt: string | null;
  consultationStartedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  consultationNotes: string | null;
  diagnosis: string | null;
  followUpDate: string | null;
  version: number;
  createdAt: string;
  patient: {
    id: string;
    mrn: string;
    fullName: string;
    phone: string;
    email: string | null;
    gender: Gender;
    dateOfBirth: string;
    bloodGroup: string | null;
    allergies: string | null;
  };
  doctor: { id: string; fullName: string; email: string; specialization: string; qualifications: string; consultationFee: number };
  branch: { id: string; name: string; code: string; address: string; phone: string };
  invoice: InvoiceEmbedded | null;
  labOrders: { id: string; orderNumber: string; status: LabOrderStatus; createdAt: string; tests: string[]; invoice: InvoiceSummary | null }[];
  bookedBy: { fullName: string; role: Role } | null;
  cancelledBy: { fullName: string } | null;
}

export interface QueueVisitBase {
  id: string;
  tokenNumber: number;
  status: AppointmentStatus;
  slotStart: string;
  slotEnd: string;
  checkedInAt: string | null;
  consultationStartedAt: string | null;
  completedAt: string | null;
  patient: PatientRef;
  invoice: InvoiceSummary | null;
}

export interface QueueStaffData {
  doctor: { id: string; fullName: string; specialization: string; branchId: string | null; branchName: string | null };
  date: string;
  isToday: boolean;
  generatedAt: string;
  current: (QueueVisitBase & { waitedMinutes: number | null; remainingMinutes: number }) | null;
  waiting: (QueueVisitBase & { position: number; estimatedStart: string; estimatedWaitMinutes: number })[];
  upcoming: QueueVisitBase[];
  completed: (QueueVisitBase & { waitedMinutes: number | null; durationMinutes: number | null })[];
  needsReschedule: (QueueVisitBase & { needsRescheduleReason: string | null })[];
  stats: {
    total: number;
    waiting: number;
    completed: number;
    avgConsultationMinutes: number;
    inProgressRemainingMinutes: number;
    lastConsultationMinutes: number | null;
    historySampleSize: number;
    usingHistoricalAverage: boolean;
  };
}

export interface QueuePublicData {
  doctor: { id: string; fullName: string; specialization: string; branchName: string | null };
  date: string;
  isToday: boolean;
  generatedAt: string;
  current: { tokenNumber: number; startedAt: string | null; remainingMinutes: number } | null;
  waiting: { tokenNumber: number; position: number; slotStart: string; estimatedStart: string; estimatedWaitMinutes: number }[];
  stats: {
    waitingCount: number;
    completedCount: number;
    total: number;
    avgConsultationMinutes: number;
    lastCalledToken: number | null;
    nextToken: number | null;
  };
}

export interface LabOrderRow {
  id: string;
  orderNumber: string;
  status: LabOrderStatus;
  createdAt: string;
  releasedAt: string | null;
  sampleBarcode: string | null;
  reportCode: string | null;
  rejectionReason: string | null;
  patient: PatientRef;
  doctorName: string | null;
  branch: { id: string; name: string; code: string };
  invoice: InvoiceSummary | null;
  tests: string[];
  abnormalCount: number;
}

export interface LabOrderItem {
  id: string;
  testCode: string;
  testName: string;
  price: number;
  resultValue: string | null;
  resultUnit: string | null;
  referenceRange: string | null;
  flag: ResultFlag | null;
  enteredBy: string | null;
  enteredAt: string | null;
}

export interface LabOrderDetail {
  id: string;
  orderNumber: string;
  status: LabOrderStatus;
  notes: string | null;
  sampleBarcode: string | null;
  reportCode: string | null;
  rejectionReason: string | null;
  reviewNote: string | null;
  submittedById?: string | null;
  version: number;
  createdAt: string;
  collectedAt: string | null;
  processingStartedAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  releasedAt: string | null;
  patient: {
    id: string;
    mrn: string;
    fullName: string;
    phone: string;
    email: string | null;
    gender: Gender;
    dateOfBirth: string;
    bloodGroup: string | null;
    allergies: string | null;
  };
  doctor: { id: string; fullName: string; email: string; specialization: string } | null;
  branch: { id: string; name: string; code: string; address: string; phone: string };
  appointment: { id: string; appointmentDate: string; tokenNumber: number } | null;
  people: { createdBy: string; collectedBy: string | null; submittedBy: string | null; reviewedBy: string | null };
  items: LabOrderItem[];
  invoice: InvoiceEmbedded | null;
}

export interface LabTestItem {
  id: string;
  code: string;
  name: string;
  category: string;
  sampleType: string;
  price: number;
  turnaroundHours: number;
  unit: string | null;
  referenceRange: string | null;
  isActive: boolean;
}

export interface PatientListItem {
  id: string;
  mrn: string;
  fullName: string;
  phone: string;
  email: string | null;
  gender: Gender;
  dateOfBirth: string;
  age: number;
  bloodGroup: string | null;
  branchName: string;
  hasPortalAccount: boolean;
  appointmentsCount: number;
  labOrdersCount: number;
}

export interface PatientDetail {
  id: string;
  mrn: string;
  fullName: string;
  phone: string;
  email: string | null;
  gender: Gender;
  dateOfBirth: string;
  age: number;
  bloodGroup: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  allergies: string | null;
  registrationBranch: { id: string; name: string; code: string };
  hasPortalAccount: boolean;
  portalEmail: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  outstandingBalance: number;
  appointments: {
    id: string;
    appointmentDate: string;
    slotStart: string;
    slotEnd: string;
    tokenNumber: number;
    status: AppointmentStatus;
    doctorName: string;
    doctorId: string;
    branchName: string;
    invoice: InvoiceSummary | null;
  }[];
  labOrders: {
    id: string;
    orderNumber: string;
    status: LabOrderStatus;
    createdAt: string;
    releasedAt: string | null;
    doctorName: string | null;
    branchName: string;
    tests: string[];
  }[];
  invoices: (InvoiceSummary & { createdAt: string })[];
}

export interface NotificationItem {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface StaffMember {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  roleLabel: string;
  isActive: boolean;
  branchId: string | null;
  branchName: string | null;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
  doctorId: string | null;
  specialization: string | null;
  consultationFee: number | null;
}

export interface AuditLogRow {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: Role | null;
  branchId: string | null;
  branchName: string | null;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
  diff: Record<string, { from: unknown; to: unknown }> | null;
  reason: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface FinanceSummary {
  range: { from: string; to: string; days: number };
  totals: {
    invoiceCount: number;
    cancelledCount: number;
    billed: number;
    discounts: number;
    collected: number;
    refunded: number;
    netCollected: number;
    outstanding: number;
    paymentsCount: number;
    refundsCount: number;
    averageInvoice: number;
  };
  byMethod: { method: PaymentMethod; label: string; collected: number; refunded: number; net: number; count: number }[];
  daily: { date: string; billed: number; collected: number; refunds: number; net: number; invoices: number }[];
}

export interface DashboardData {
  generatedAt: string;
  today: string;
  rangeDays: number;
  range: { from: string; to: string };
  scope: { branchId: string | null };
  branches: {
    id: string;
    code: string;
    name: string;
    isActive: boolean;
    appointmentsToday: number;
    completedToday: number;
    waitingNow: number;
    inConsultation: number;
    revenueToday: number;
    outstanding: number;
    pendingLab: number;
    awaitingReview: number;
    doctorsOnDuty: number;
    doctorsTotal: number;
  }[];
  todayStats: {
    total: number;
    active: number;
    scheduled: number;
    checkedIn: number;
    inConsultation: number;
    completed: number;
    cancelled: number;
    noShow: number;
    needsReschedule: number;
    waitingNow: number;
    avgWaitMinutes: number | null;
    revenueToday: number;
    collectedToday: number;
    refundedToday: number;
    outstandingTotal: number;
  };
  rangeStats: {
    appointments: number;
    completed: number;
    completionRate: number;
    billed: number;
    collected: number;
    refunded: number;
    netCollected: number;
    labOrders: number;
  };
  laboratory: {
    pending: number;
    awaitingReview: number;
    releasedToday: number;
    avgTurnaroundHours: number | null;
    statusCounts: Record<LabOrderStatus, number>;
    topTests: { name: string; count: number }[];
  };
  doctorsToday: {
    id: string;
    fullName: string;
    specialization: string;
    branchId: string | null;
    branchName: string | null;
    onDuty: boolean;
    status: "IN_CONSULTATION" | "AVAILABLE" | "OFF_DUTY";
    statusNote: string | null;
    appointmentsToday: number;
    completedToday: number;
    waitingNow: number;
    inConsultation: boolean;
    nextSlotStart: string | null;
  }[];
  trend: { date: string; appointments: number; completed: number; collected: number; refunds: number; revenue: number; labOrders: number }[];
  trendPeak: number;
}
