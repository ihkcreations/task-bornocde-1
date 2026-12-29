// Hand-maintained OpenAPI 3.0 description of the MediFlow REST API.
// Served at GET /api/openapi and rendered with Swagger UI at /docs.

type Json = Record<string, unknown>;

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: unknown) => ({ "application/json": { schema } });
const err = { description: "Error response", content: json(ref("Error")) };
const errors = (codes: number[]) => Object.fromEntries(codes.map((c) => [String(c), err]));
const success = (schema: unknown, description = "Success") => ({ description, content: json(schema) });
const reqBody = (schema: unknown) => ({ required: true, content: json(schema) });
const envelope = (key: string, schema: unknown, extra: Json = {}) => ({
  type: "object",
  properties: { [key]: schema, ...extra },
  required: [key],
});
const pathId = (name = "id") => ({ name, in: "path" as const, required: true, schema: { type: "string" }, description: `The ${name} of the resource` });
const q = (name: string, description: string, schema: Json = { type: "string" }, required = false) => ({ name, in: "query" as const, required, description, schema });
const bearerNote = "Session cookie `mediflow_session` (httpOnly) issued by /api/auth/login.";
const publicOp = { security: [] as Json[] };

const commonErrorRefs = (extra: number[] = []) => errors([400, 401, 403, 404, 409, 422, ...extra]);

const schemas: Record<string, Json> = {
  Error: {
    type: "object",
    properties: {
      error: {
        type: "object",
        properties: {
          code: { type: "string", example: "SLOT_TAKEN" },
          message: { type: "string", example: "Sorry, that slot was just booked by someone else. Please pick another available time." },
          details: { description: "Optional structured context (field errors, conflicting record, etc.)" },
        },
        required: ["code", "message"],
      },
    },
    required: ["error"],
  },
  Role: { type: "string", enum: ["ADMIN", "RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST", "PATIENT"] },
  SessionUser: {
    type: "object",
    properties: {
      id: { type: "string" },
      email: { type: "string", format: "email" },
      fullName: { type: "string" },
      role: ref("Role"),
      branchId: { type: "string", nullable: true },
      branchName: { type: "string", nullable: true },
      doctorId: { type: "string", nullable: true },
      patientId: { type: "string", nullable: true },
    },
    required: ["id", "email", "fullName", "role"],
  },
  LoginRequest: {
    type: "object",
    properties: { email: { type: "string", format: "email" }, password: { type: "string" } },
    required: ["email", "password"],
  },
  RegisterRequest: {
    type: "object",
    properties: {
      fullName: { type: "string" },
      email: { type: "string", format: "email" },
      phone: { type: "string", example: "01712345678" },
      password: { type: "string", description: "Min 8 chars with at least one letter and one number" },
      gender: { type: "string", enum: ["MALE", "FEMALE", "OTHER"] },
      dateOfBirth: { type: "string", example: "1992-04-18" },
      branchId: { type: "string" },
      address: { type: "string", nullable: true },
    },
    required: ["fullName", "email", "phone", "password", "gender", "dateOfBirth", "branchId"],
  },
  LoginResponse: envelope("user", ref("SessionUser"), { redirectTo: { type: "string", example: "/dashboard" } }),
  Branch: {
    type: "object",
    properties: {
      id: { type: "string" },
      code: { type: "string", example: "UTTARA" },
      name: { type: "string" },
      address: { type: "string" },
      phone: { type: "string" },
      email: { type: "string", nullable: true },
      isActive: { type: "boolean" },
    },
  },
  Schedule: {
    type: "object",
    properties: {
      id: { type: "string" },
      doctorId: { type: "string" },
      branchId: { type: "string" },
      dayOfWeek: { type: "integer", minimum: 0, maximum: 6, description: "0 = Sunday … 6 = Saturday" },
      startTime: { type: "string", example: "10:00" },
      endTime: { type: "string", example: "13:00" },
      slotMinutes: { type: "integer", example: 20 },
      isActive: { type: "boolean" },
    },
  },
  Doctor: {
    type: "object",
    properties: {
      id: { type: "string" },
      userId: { type: "string" },
      fullName: { type: "string" },
      email: { type: "string" },
      phone: { type: "string", nullable: true },
      isActive: { type: "boolean" },
      branchId: { type: "string", nullable: true },
      branchName: { type: "string", nullable: true },
      specialization: { type: "string" },
      qualifications: { type: "string" },
      consultationFee: { type: "number", example: 800 },
      bio: { type: "string", nullable: true },
      isAcceptingAppointments: { type: "boolean" },
      schedules: { type: "array", items: ref("Schedule") },
    },
  },
  UpdateDoctorRequest: {
    type: "object",
    properties: {
      specialization: { type: "string" },
      qualifications: { type: "string" },
      consultationFee: { type: "number" },
      bio: { type: "string", nullable: true },
      isAcceptingAppointments: { type: "boolean" },
    },
  },
  CreateScheduleRequest: {
    type: "object",
    properties: {
      doctorId: { type: "string" },
      dayOfWeek: { type: "integer", minimum: 0, maximum: 6 },
      startTime: { type: "string", example: "17:00" },
      endTime: { type: "string", example: "21:00" },
      slotMinutes: { type: "integer", example: 20 },
    },
    required: ["doctorId", "dayOfWeek", "startTime", "endTime", "slotMinutes"],
  },
  UpdateScheduleRequest: {
    type: "object",
    properties: {
      startTime: { type: "string" },
      endTime: { type: "string" },
      slotMinutes: { type: "integer" },
      isActive: { type: "boolean" },
    },
  },
  ScheduleOverride: {
    type: "object",
    properties: {
      id: { type: "string" },
      doctorId: { type: "string" },
      branchId: { type: "string" },
      date: { type: "string", example: "2026-12-31" },
      type: { type: "string", enum: ["DAY_OFF", "MODIFIED_HOURS"] },
      startTime: { type: "string", nullable: true },
      endTime: { type: "string", nullable: true },
      slotMinutes: { type: "integer", nullable: true },
      reason: { type: "string" },
      createdByName: { type: "string", nullable: true },
      createdAt: { type: "string", format: "date-time" },
    },
  },
  CreateOverrideRequest: {
    type: "object",
    properties: {
      doctorId: { type: "string" },
      date: { type: "string", example: "2026-12-31" },
      type: { type: "string", enum: ["DAY_OFF", "MODIFIED_HOURS"] },
      startTime: { type: "string", nullable: true, description: "Required for MODIFIED_HOURS" },
      endTime: { type: "string", nullable: true, description: "Required for MODIFIED_HOURS" },
      slotMinutes: { type: "integer", nullable: true, default: 20 },
      reason: { type: "string", minLength: 3, example: "Emergency leave" },
    },
    required: ["doctorId", "date", "type", "reason"],
  },
  ScheduleOverview: {
    type: "object",
    properties: {
      doctor: { type: "object", additionalProperties: true },
      schedules: { type: "array", items: ref("Schedule") },
      overrides: { type: "array", items: ref("ScheduleOverride") },
    },
  },
  Slot: {
    type: "object",
    properties: {
      startTime: { type: "string", example: "10:20" },
      endTime: { type: "string", example: "10:40" },
      slotStart: { type: "string", format: "date-time" },
      slotEnd: { type: "string", format: "date-time" },
      branchId: { type: "string" },
      available: { type: "boolean" },
    },
  },
  Availability: {
    type: "object",
    properties: {
      doctor: {
        type: "object",
        properties: {
          id: { type: "string" },
          fullName: { type: "string" },
          specialization: { type: "string" },
          consultationFee: { type: "number" },
          branchId: { type: "string" },
          branchName: { type: "string", nullable: true },
          isAcceptingAppointments: { type: "boolean" },
        },
      },
      date: { type: "string" },
      dayOfWeek: { type: "integer" },
      override: {
        type: "object",
        nullable: true,
        properties: { type: { type: "string" }, startTime: { type: "string", nullable: true }, endTime: { type: "string", nullable: true }, reason: { type: "string" } },
      },
      slots: { type: "array", items: ref("Slot") },
      availableCount: { type: "integer" },
    },
  },
  Patient: {
    type: "object",
    properties: {
      id: { type: "string" },
      mrn: { type: "string", example: "PT-000001" },
      fullName: { type: "string" },
      phone: { type: "string" },
      email: { type: "string", nullable: true },
      gender: { type: "string", enum: ["MALE", "FEMALE", "OTHER"] },
      dateOfBirth: { type: "string", example: "1988-03-12" },
      bloodGroup: { type: "string", nullable: true },
      address: { type: "string", nullable: true },
      emergencyContactName: { type: "string", nullable: true },
      emergencyContactPhone: { type: "string", nullable: true },
      allergies: { type: "string", nullable: true },
      version: { type: "integer", description: "Pass as expectedVersion when updating (optimistic locking)" },
    },
  },
  CreatePatientRequest: {
    type: "object",
    properties: {
      fullName: { type: "string" },
      phone: { type: "string" },
      email: { type: "string", nullable: true },
      gender: { type: "string", enum: ["MALE", "FEMALE", "OTHER"] },
      dateOfBirth: { type: "string", example: "1988-03-12" },
      bloodGroup: { type: "string", nullable: true },
      address: { type: "string", nullable: true },
      emergencyContactName: { type: "string", nullable: true },
      emergencyContactPhone: { type: "string", nullable: true },
      allergies: { type: "string", nullable: true },
      branchId: { type: "string", description: "Admin only; receptionists always register at their own branch" },
    },
    required: ["fullName", "phone", "gender", "dateOfBirth"],
  },
  UpdatePatientRequest: {
    allOf: [
      { $ref: "#/components/schemas/CreatePatientRequest" },
      { type: "object", properties: { expectedVersion: { type: "integer", description: "Version of the record you loaded. A stale version returns 409 VERSION_CONFLICT with the latest data." } }, required: ["expectedVersion"] },
    ],
  },
  InvoiceSummary: {
    type: "object",
    properties: {
      id: { type: "string" },
      invoiceNumber: { type: "string", example: "INV-20261229-0001" },
      status: { type: "string", enum: ["UNPAID", "PARTIALLY_PAID", "PAID", "CANCELLED"] },
      total: { type: "number" },
      paidAmount: { type: "number" },
      balanceDue: { type: "number" },
    },
  },
  Appointment: {
    type: "object",
    properties: {
      id: { type: "string" },
      appointmentDate: { type: "string", example: "2026-12-29" },
      slotStart: { type: "string", format: "date-time" },
      slotEnd: { type: "string", format: "date-time" },
      tokenNumber: { type: "integer", description: "Serial number in the doctor's queue for that day" },
      status: { type: "string", enum: ["SCHEDULED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED", "CANCELLED", "NO_SHOW", "NEEDS_RESCHEDULE"] },
      chiefComplaint: { type: "string", nullable: true },
      needsRescheduleReason: { type: "string", nullable: true },
      patient: { type: "object", additionalProperties: true },
      doctor: { type: "object", additionalProperties: true },
      branch: { type: "object", additionalProperties: true },
      invoice: { allOf: [ref("InvoiceSummary")], nullable: true },
      version: { type: "integer" },
    },
  },
  BookAppointmentRequest: {
    type: "object",
    properties: {
      doctorId: { type: "string" },
      date: { type: "string", example: "2026-12-30" },
      startTime: { type: "string", example: "10:20" },
      patientId: { type: "string", description: "Required for reception/admin; ignored for patients (booked for themselves)" },
      chiefComplaint: { type: "string", nullable: true },
    },
    required: ["doctorId", "date", "startTime"],
  },
  RescheduleRequest: {
    type: "object",
    properties: { date: { type: "string" }, startTime: { type: "string" }, reason: { type: "string", nullable: true } },
    required: ["date", "startTime"],
  },
  CancelRequest: { type: "object", properties: { reason: { type: "string", minLength: 2 } }, required: ["reason"] },
  CompleteRequest: {
    type: "object",
    properties: { consultationNotes: { type: "string" }, diagnosis: { type: "string", nullable: true }, followUpDate: { type: "string", nullable: true } },
    required: ["consultationNotes"],
  },
  NoShowRequest: { type: "object", properties: { note: { type: "string" } } },
  CallNextRequest: { type: "object", properties: { doctorId: { type: "string" }, date: { type: "string" } }, required: ["doctorId"] },
  QueuePublicSnapshot: {
    type: "object",
    description: "Token-only queue snapshot. Never contains patient names, phone numbers, MRNs or invoices.",
    properties: {
      doctor: { type: "object", properties: { id: { type: "string" }, fullName: { type: "string" }, specialization: { type: "string" }, branchName: { type: "string", nullable: true } } },
      date: { type: "string" },
      isToday: { type: "boolean" },
      generatedAt: { type: "string", format: "date-time" },
      current: {
        type: "object",
        nullable: true,
        properties: { tokenNumber: { type: "integer" }, startedAt: { type: "string", format: "date-time" }, remainingMinutes: { type: "integer" } },
      },
      waiting: {
        type: "array",
        items: {
          type: "object",
          properties: { tokenNumber: { type: "integer" }, position: { type: "integer" }, slotStart: { type: "string", format: "date-time" }, estimatedStart: { type: "string", format: "date-time" }, estimatedWaitMinutes: { type: "integer" } },
        },
      },
      stats: {
        type: "object",
        properties: { waitingCount: { type: "integer" }, completedCount: { type: "integer" }, total: { type: "integer" }, avgConsultationMinutes: { type: "integer" }, lastCalledToken: { type: "integer", nullable: true }, nextToken: { type: "integer", nullable: true } },
      },
    },
  },
  QueueStaffSnapshot: {
    type: "object",
    description: "Full staff queue snapshot: current consultation, waiting list with ETA, upcoming, completed and statistics.",
    properties: {
      doctor: { type: "object", additionalProperties: true },
      date: { type: "string" },
      isToday: { type: "boolean" },
      generatedAt: { type: "string", format: "date-time" },
      current: { type: "object", nullable: true, additionalProperties: true },
      waiting: { type: "array", items: { type: "object", additionalProperties: true } },
      upcoming: { type: "array", items: { type: "object", additionalProperties: true } },
      completed: { type: "array", items: { type: "object", additionalProperties: true } },
      needsReschedule: { type: "array", items: { type: "object", additionalProperties: true } },
      stats: {
        type: "object",
        properties: { total: { type: "integer" }, waiting: { type: "integer" }, completed: { type: "integer" }, avgConsultationMinutes: { type: "integer" }, inProgressRemainingMinutes: { type: "integer" }, lastConsultationMinutes: { type: "integer", nullable: true }, historySampleSize: { type: "integer" }, usingHistoricalAverage: { type: "boolean" } },
      },
    },
  },
  LabTest: {
    type: "object",
    properties: {
      id: { type: "string" },
      code: { type: "string", example: "CBC" },
      name: { type: "string" },
      category: { type: "string" },
      sampleType: { type: "string" },
      price: { type: "number" },
      turnaroundHours: { type: "integer" },
      unit: { type: "string", nullable: true },
      referenceRange: { type: "string", nullable: true },
      isActive: { type: "boolean" },
    },
  },
  CreateLabTestRequest: {
    type: "object",
    properties: {
      code: { type: "string", example: "VITD" },
      name: { type: "string" },
      category: { type: "string" },
      sampleType: { type: "string" },
      price: { type: "number" },
      turnaroundHours: { type: "integer" },
      unit: { type: "string", nullable: true },
      referenceRange: { type: "string", nullable: true },
    },
    required: ["code", "name", "category", "sampleType", "price", "turnaroundHours"],
  },
  LabOrder: {
    type: "object",
    properties: {
      id: { type: "string" },
      orderNumber: { type: "string", example: "LAB-20261229-0001" },
      status: { type: "string", enum: ["ORDERED", "SAMPLE_COLLECTED", "IN_PROGRESS", "AWAITING_REVIEW", "RELEASED", "CANCELLED"] },
      notes: { type: "string", nullable: true },
      sampleBarcode: { type: "string", nullable: true },
      reportCode: { type: "string", nullable: true },
      rejectionReason: { type: "string", nullable: true },
      reviewNote: { type: "string", nullable: true },
      version: { type: "integer" },
      patient: { type: "object", additionalProperties: true },
      doctor: { type: "object", nullable: true, additionalProperties: true },
      branch: { type: "object", additionalProperties: true },
      items: { type: "array", items: { type: "object", additionalProperties: true } },
      invoice: { allOf: [ref("InvoiceSummary")], nullable: true },
      people: { type: "object", additionalProperties: true },
    },
  },
  CreateLabOrderRequest: {
    type: "object",
    properties: {
      patientId: { type: "string" },
      labTestIds: { type: "array", items: { type: "string" }, minItems: 1 },
      appointmentId: { type: "string", nullable: true },
      branchId: { type: "string", nullable: true, description: "Admin only, when not linked to an appointment" },
      notes: { type: "string", nullable: true },
    },
    required: ["patientId", "labTestIds"],
  },
  LabTransitionRequest: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["COLLECT_SAMPLE", "START_PROCESSING", "SUBMIT_RESULTS", "RELEASE", "REJECT", "CANCEL"] },
      version: { type: "integer", description: "Order version you loaded (optimistic lock)" },
      results: {
        type: "array",
        description: "Required for SUBMIT_RESULTS; one entry per test item",
        items: {
          type: "object",
          properties: { itemId: { type: "string" }, resultValue: { type: "string" }, resultUnit: { type: "string", nullable: true }, referenceRange: { type: "string", nullable: true }, flag: { type: "string", enum: ["NORMAL", "LOW", "HIGH", "CRITICAL"], nullable: true } },
          required: ["itemId", "resultValue"],
        },
      },
      reviewNote: { type: "string", nullable: true },
      rejectionReason: { type: "string", nullable: true, description: "Required for REJECT" },
      reason: { type: "string", nullable: true, description: "Required for CANCEL" },
    },
    required: ["action", "version"],
  },
  PaymentRequest: {
    type: "object",
    properties: { amount: { type: "number", example: 500 }, method: { type: "string", enum: ["CASH", "CARD", "BKASH", "NAGAD"] }, reference: { type: "string", nullable: true }, note: { type: "string", nullable: true } },
    required: ["amount", "method"],
  },
  RefundRequest: {
    type: "object",
    properties: { amount: { type: "number" }, reason: { type: "string" }, method: { type: "string", enum: ["CASH", "CARD", "BKASH", "NAGAD"] } },
    required: ["amount", "reason", "method"],
  },
  DiscountRequest: { type: "object", properties: { discountAmount: { type: "number" }, reason: { type: "string", nullable: true } }, required: ["discountAmount"] },
  CancelInvoiceRequest: {
    type: "object",
    properties: { reason: { type: "string" }, refundMethod: { type: "string", enum: ["CASH", "CARD", "BKASH", "NAGAD"], nullable: true, description: "Required when the invoice has collected payments" } },
    required: ["reason"],
  },
  Invoice: {
    type: "object",
    properties: {
      id: { type: "string" },
      invoiceNumber: { type: "string" },
      status: { type: "string", enum: ["UNPAID", "PARTIALLY_PAID", "PAID", "CANCELLED"] },
      subtotal: { type: "number" },
      discountAmount: { type: "number" },
      total: { type: "number" },
      paidAmount: { type: "number" },
      balanceDue: { type: "number" },
      refundedAmount: { type: "number" },
      version: { type: "integer" },
      patient: { type: "object", additionalProperties: true },
      items: { type: "array", items: { type: "object", additionalProperties: true } },
      payments: { type: "array", items: { type: "object", additionalProperties: true } },
      refunds: { type: "array", items: { type: "object", additionalProperties: true } },
    },
  },
  CreateUserRequest: {
    type: "object",
    properties: {
      fullName: { type: "string" },
      email: { type: "string", format: "email" },
      phone: { type: "string", nullable: true },
      role: { type: "string", enum: ["ADMIN", "RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST"] },
      branchId: { type: "string", nullable: true, description: "Required for non-admin roles" },
      password: { type: "string" },
      specialization: { type: "string", description: "Required for DOCTOR" },
      qualifications: { type: "string", description: "Required for DOCTOR" },
      consultationFee: { type: "number", description: "Required for DOCTOR" },
    },
    required: ["fullName", "email", "role", "password"],
  },
  UpdateUserRequest: {
    type: "object",
    properties: { fullName: { type: "string" }, phone: { type: "string", nullable: true }, branchId: { type: "string", nullable: true }, isActive: { type: "boolean" }, password: { type: "string", nullable: true } },
  },
  CreateBranchRequest: {
    type: "object",
    properties: { code: { type: "string", example: "MIRPUR" }, name: { type: "string" }, address: { type: "string" }, phone: { type: "string" }, email: { type: "string", nullable: true } },
    required: ["code", "name", "address", "phone"],
  },
  UpdateBranchRequest: {
    type: "object",
    properties: { name: { type: "string" }, address: { type: "string" }, phone: { type: "string" }, email: { type: "string", nullable: true }, isActive: { type: "boolean" } },
  },
  Notification: {
    type: "object",
    properties: { id: { type: "string" }, type: { type: "string" }, title: { type: "string" }, body: { type: "string" }, link: { type: "string", nullable: true }, readAt: { type: "string", format: "date-time", nullable: true }, createdAt: { type: "string", format: "date-time" } },
  },
};

const paths: Record<string, Json> = {
  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------
  "/api/auth/login": {
    post: {
      tags: ["Auth"], summary: "Sign in with email and password", ...publicOp,
      requestBody: reqBody(ref("LoginRequest")),
      responses: { 200: success(ref("LoginResponse")), 423: err, ...errors([401, 403, 422, 500]) },
    },
  },
  "/api/auth/register": {
    post: {
      tags: ["Auth"], summary: "Register a patient portal account (links to an existing record when phone + name match)", ...publicOp,
      requestBody: reqBody(ref("RegisterRequest")),
      responses: { 201: success(ref("LoginResponse")), ...errors([409, 422, 500]) },
    },
  },
  "/api/auth/logout": {
    post: { tags: ["Auth"], summary: "Sign out and revoke the current session", responses: { 200: success({ type: "object", properties: { success: { type: "boolean" } } }), ...errors([500]) } },
  },
  "/api/auth/me": {
    get: { tags: ["Auth"], summary: "Current signed-in user", responses: { 200: success(envelope("user", ref("SessionUser"))), ...errors([401, 500]) } },
  },

  // -------------------------------------------------------------------------
  // Reference / doctors / schedules
  // -------------------------------------------------------------------------
  "/api/branches": {
    get: { tags: ["Reference"], summary: "List active branches (public)", ...publicOp, responses: { 200: success(envelope("branches", { type: "array", items: ref("Branch") })), ...errors([500]) } },
  },
  "/api/doctors": {
    get: {
      tags: ["Doctors"], summary: "List doctors with their active weekly schedules",
      parameters: [q("all", "Admin only: include inactive doctors", { type: "string", enum: ["1"] })],
      responses: { 200: success(envelope("doctors", { type: "array", items: ref("Doctor") })), ...errors([401, 500]) },
    },
  },
  "/api/doctors/{id}": {
    get: { tags: ["Doctors"], summary: "Get a doctor profile", parameters: [pathId()], responses: { 200: success(envelope("doctor", ref("Doctor"))), ...commonErrorRefs() } },
    patch: {
      tags: ["Doctors"], summary: "Update doctor profile (admin)", parameters: [pathId()],
      requestBody: reqBody(ref("UpdateDoctorRequest")),
      responses: { 200: success(envelope("doctor", ref("Doctor"))), ...errors([400, 401, 403, 404, 422, 500]) },
    },
  },
  "/api/schedules": {
    get: {
      tags: ["Schedules"], summary: "Weekly schedule + overrides for a doctor (admin: any doctor, doctor: self)",
      parameters: [q("doctorId", "Doctor profile id (optional for doctors)", { type: "string" })],
      responses: { 200: success(ref("ScheduleOverview")), ...errors([400, 401, 403, 404, 500]) },
    },
    post: {
      tags: ["Schedules"], summary: "Add a weekly availability session (admin)",
      requestBody: reqBody(ref("CreateScheduleRequest")),
      responses: { 201: success(envelope("schedule", ref("Schedule"))), ...errors([401, 403, 409, 422, 500]) },
    },
  },
  "/api/schedules/{id}": {
    patch: {
      tags: ["Schedules"], summary: "Update a weekly session (admin). Blocked with 409 SCHEDULE_IN_USE if future appointments would be invalidated.",
      parameters: [pathId()], requestBody: reqBody(ref("UpdateScheduleRequest")),
      responses: { 200: success(envelope("schedule", ref("Schedule"))), ...errors([401, 403, 404, 409, 422, 500]) },
    },
    delete: {
      tags: ["Schedules"], summary: "Delete a weekly session (admin). Blocked with 409 SCHEDULE_IN_USE if future appointments exist.",
      parameters: [pathId()],
      responses: { 200: success({ type: "object", properties: { success: { type: "boolean" } } }), ...errors([401, 403, 404, 409, 500]) },
    },
  },
  "/api/schedules/overrides": {
    post: {
      tags: ["Schedules"], summary: "Create a day-off or modified-hours override; affected appointments become NEEDS_RESCHEDULE and patients are notified",
      requestBody: reqBody(ref("CreateOverrideRequest")),
      responses: {
        201: success({ type: "object", properties: { override: ref("ScheduleOverride"), affectedCount: { type: "integer" }, affectedAppointments: { type: "array", items: { type: "object", additionalProperties: true } } } }),
        ...errors([401, 403, 409, 422, 500]),
      },
    },
  },
  "/api/schedules/overrides/{id}": {
    delete: {
      tags: ["Schedules"], summary: "Remove a future override (doctor self or admin); the regular weekly schedule applies again",
      parameters: [pathId()],
      responses: { 200: success({ type: "object", properties: { success: { type: "boolean" } } }), ...errors([401, 403, 404, 422, 500]) },
    },
  },

  // -------------------------------------------------------------------------
  // Patients
  // -------------------------------------------------------------------------
  "/api/patients": {
    get: {
      tags: ["Patients"], summary: "Search patients across all branches (staff only)",
      parameters: [q("q", "Name, phone or MRN"), q("page", "Page number", { type: "integer", default: 1 }), q("limit", "Page size (max 50)", { type: "integer", default: 15 })],
      responses: { 200: success({ type: "object", properties: { items: { type: "array", items: ref("Patient") }, total: { type: "integer" }, page: { type: "integer" }, limit: { type: "integer" }, totalPages: { type: "integer" } } }), ...errors([401, 403, 500]) },
    },
    post: {
      tags: ["Patients"], summary: "Register a new patient (reception/admin). Duplicate phone numbers are rejected with 409 PHONE_TAKEN.",
      requestBody: reqBody(ref("CreatePatientRequest")),
      responses: { 201: success(envelope("patient", ref("Patient"))), ...errors([401, 403, 409, 422, 500]) },
    },
  },
  "/api/patients/{id}": {
    get: { tags: ["Patients"], summary: "Patient profile with visit history, invoices and lab orders", parameters: [pathId()], responses: { 200: success(envelope("patient", ref("Patient"))), ...commonErrorRefs() } },
    patch: {
      tags: ["Patients"], summary: "Update a patient with optimistic locking (expectedVersion). Stale writes return 409 VERSION_CONFLICT with the latest data.",
      parameters: [pathId()], requestBody: reqBody(ref("UpdatePatientRequest")),
      responses: { 200: success(envelope("patient", ref("Patient"))), ...errors([401, 403, 404, 409, 422, 500]) },
    },
  },

  // -------------------------------------------------------------------------
  // Appointments & queue
  // -------------------------------------------------------------------------
  "/api/availability": {
    get: {
      tags: ["Appointments"], summary: "Available, booked and past slots for a doctor on a date (today … +60 days)",
      parameters: [q("doctorId", "Doctor profile id", { type: "string" }, true), q("date", "Date YYYY-MM-DD", { type: "string" }, true)],
      responses: { 200: success(ref("Availability")), ...errors([401, 404, 422, 500]) },
    },
  },
  "/api/appointments": {
    get: {
      tags: ["Appointments"], summary: "List appointments (patients: own; doctors: own; reception: own branch; admin: all)",
      parameters: [q("date", "Exact date YYYY-MM-DD"), q("from", "From date"), q("to", "To date"), q("doctorId", "Filter by doctor"), q("branchId", "Admin only"), q("patientId", "Staff only"), q("status", "Comma separated statuses"), q("limit", "Max rows (<=400)", { type: "integer" })],
      responses: { 200: success({ type: "object", properties: { items: { type: "array", items: ref("Appointment") } } }), ...errors([401, 403, 422, 500]) },
    },
    post: {
      tags: ["Appointments"], summary: "Book an appointment (patient self-service, reception or admin). Serialises booking per doctor + date and creates the consultation invoice.",
      requestBody: reqBody(ref("BookAppointmentRequest")),
      responses: { 201: success(envelope("appointment", ref("Appointment"))), ...errors([401, 403, 404, 409, 422, 500]) },
    },
  },
  "/api/appointments/{id}": {
    get: { tags: ["Appointments"], summary: "Appointment detail with invoice and lab orders", parameters: [pathId()], responses: { 200: success(envelope("appointment", ref("Appointment"))), ...commonErrorRefs() } },
  },
  "/api/appointments/{id}/reschedule": {
    post: {
      tags: ["Appointments"], summary: "Move an appointment to a free slot with the same doctor (SCHEDULED, CHECKED_IN or NEEDS_RESCHEDULE)",
      parameters: [pathId()], requestBody: reqBody(ref("RescheduleRequest")),
      responses: { 200: success(envelope("appointment", ref("Appointment"))), ...commonErrorRefs() },
    },
  },
  "/api/appointments/{id}/cancel": {
    post: {
      tags: ["Appointments"], summary: "Cancel an appointment. Unpaid invoice is cancelled automatically; paid amounts are refundable at reception.",
      parameters: [pathId()], requestBody: reqBody(ref("CancelRequest")),
      responses: { 200: success({ type: "object", properties: { id: { type: "string" }, status: { type: "string" }, refundableAmount: { type: "number" }, invoiceCancelled: { type: "boolean" } } }), ...commonErrorRefs() },
    },
  },
  "/api/appointments/{id}/check-in": {
    post: { tags: ["Queue"], summary: "Check in a scheduled appointment on its day (reception/admin)", parameters: [pathId()], responses: { 200: success({ type: "object", properties: { id: { type: "string" }, status: { type: "string" }, tokenNumber: { type: "integer" } } }), ...commonErrorRefs() } },
  },
  "/api/appointments/{id}/no-show": {
    post: { tags: ["Queue"], summary: "Mark a scheduled/checked-in patient as no-show (reception/admin, same day)", parameters: [pathId()], requestBody: { required: false, content: json(ref("NoShowRequest")) }, responses: { 200: success({ type: "object", properties: { id: { type: "string" }, status: { type: "string" } } }), ...commonErrorRefs() } },
  },
  "/api/appointments/{id}/complete": {
    post: {
      tags: ["Queue"], summary: "Complete an in-progress consultation (owning doctor or admin)",
      parameters: [pathId()], requestBody: reqBody(ref("CompleteRequest")),
      responses: { 200: success({ type: "object", properties: { id: { type: "string" }, status: { type: "string" } } }), ...commonErrorRefs() },
    },
  },
  "/api/queue": {
    get: {
      tags: ["Queue"], summary: "Queue snapshot (staff view by default; ?public=1 for the token-only view)",
      parameters: [q("doctorId", "Doctor profile id", { type: "string" }, true), q("date", "YYYY-MM-DD (defaults to today)"), q("public", "Set to 1 for the token-only snapshot", { type: "string", enum: ["1"] })],
      responses: { 200: success({ oneOf: [ref("QueueStaffSnapshot"), ref("QueuePublicSnapshot")] }), ...commonErrorRefs() },
    },
  },
  "/api/queue/call-next": {
    post: {
      tags: ["Queue"], summary: "Call the next checked-in patient (token order). Refused with 409 CONSULTATION_IN_PROGRESS while another consultation is open.",
      requestBody: reqBody(ref("CallNextRequest")),
      responses: { 200: success({ type: "object", properties: { id: { type: "string" }, tokenNumber: { type: "integer" }, patientName: { type: "string" } } }), ...errors([401, 403, 404, 409, 422, 500]) },
    },
  },
  "/api/realtime/queue": {
    get: {
      tags: ["Queue"], summary: "Server-Sent Events stream of queue snapshots (pushes a `snapshot` event whenever the queue changes; rotates every ~50s)",
      parameters: [q("doctorId", "Doctor profile id", { type: "string" }, true), q("date", "YYYY-MM-DD"), q("mode", "staff (default) or public", { type: "string", enum: ["staff", "public"] })],
      responses: { 200: { description: "text/event-stream", content: { "text/event-stream": { schema: { type: "string" } } } }, ...errors([400, 401, 403, 404, 422]) },
    },
  },
  "/api/realtime/notifications": {
    get: {
      tags: ["Notifications"], summary: "Server-Sent Events signal for the current user's unread notification count / latest notification id",
      responses: { 200: { description: "text/event-stream", content: { "text/event-stream": { schema: { type: "string" } } } }, ...errors([401]) },
    },
  },

  // -------------------------------------------------------------------------
  // Laboratory
  // -------------------------------------------------------------------------
  "/api/lab-tests": {
    get: { tags: ["Laboratory"], summary: "List lab test catalogue (admin sees ?all=1 inactive tests too)", parameters: [q("all", "Admin only", { type: "string", enum: ["1"] })], responses: { 200: success(envelope("tests", { type: "array", items: ref("LabTest") })), ...errors([401, 500]) } },
    post: { tags: ["Laboratory"], summary: "Add a lab test to the catalogue (admin)", requestBody: reqBody(ref("CreateLabTestRequest")), responses: { 201: success(envelope("test", ref("LabTest"))), ...errors([401, 403, 409, 422, 500]) } },
  },
  "/api/lab-tests/{id}": {
    patch: {
      tags: ["Laboratory"], summary: "Update price / details / active flag of a lab test (admin)", parameters: [pathId()],
      requestBody: reqBody({ type: "object", properties: { name: { type: "string" }, category: { type: "string" }, sampleType: { type: "string" }, price: { type: "number" }, turnaroundHours: { type: "integer" }, unit: { type: "string", nullable: true }, referenceRange: { type: "string", nullable: true }, isActive: { type: "boolean" } } }),
      responses: { 200: success(envelope("test", ref("LabTest"))), ...errors([401, 403, 404, 422, 500]) },
    },
  },
  "/api/lab-orders": {
    get: {
      tags: ["Laboratory"], summary: "List lab orders (patients: own released reports; doctors: referred orders; lab/reception: branch; admin: all)",
      parameters: [q("status", "Comma separated statuses"), q("branchId", "Admin only"), q("q", "Order no., barcode, report code, patient name/phone/MRN"), q("limit", "Max rows (<=300)", { type: "integer" })],
      responses: { 200: success({ type: "object", properties: { items: { type: "array", items: { type: "object", additionalProperties: true } } } }), ...errors([401, 403, 500]) },
    },
    post: {
      tags: ["Laboratory"], summary: "Order lab tests (doctor, reception, admin). Creates the order + diagnostic invoice in one transaction.",
      requestBody: reqBody(ref("CreateLabOrderRequest")),
      responses: { 201: success(envelope("order", ref("LabOrder"))), ...errors([401, 403, 404, 409, 422, 500]) },
    },
  },
  "/api/lab-orders/{id}": {
    get: { tags: ["Laboratory"], summary: "Lab order detail (patients may only read their own released reports)", parameters: [pathId()], responses: { 200: success(envelope("order", ref("LabOrder"))), ...commonErrorRefs() } },
  },
  "/api/lab-orders/{id}/transition": {
    post: {
      tags: ["Laboratory"], summary: "Advance a lab order (collect sample → process → submit results → pathologist release/reject; or cancel). Requires the loaded version.",
      parameters: [pathId()], requestBody: reqBody(ref("LabTransitionRequest")),
      responses: { 200: success(envelope("order", ref("LabOrder"))), ...errors([401, 403, 404, 409, 422, 500]) },
    },
  },
  "/api/portal/reports": {
    get: { tags: ["Laboratory"], summary: "Patient portal: list my released reports", responses: { 200: success({ type: "object", properties: { items: { type: "array", items: { type: "object", additionalProperties: true } } } }), ...errors([401, 403, 500]) } },
  },
  "/api/portal/reports/{id}": {
    get: { tags: ["Laboratory"], summary: "Patient portal: full released report (404 for unreleased or other patients' orders)", parameters: [pathId()], responses: { 200: success(envelope("order", ref("LabOrder"))), ...errors([401, 403, 404, 500]) } },
  },

  // -------------------------------------------------------------------------
  // Billing
  // -------------------------------------------------------------------------
  "/api/invoices": {
    get: {
      tags: ["Billing"], summary: "List invoices with totals (patients: own; reception: branch; admin: all)",
      parameters: [q("status", "Comma separated statuses"), q("branchId", "Admin only"), q("q", "Invoice no., patient name/phone/MRN"), q("from", "Created from YYYY-MM-DD"), q("to", "Created to YYYY-MM-DD"), q("page", "Page", { type: "integer" }), q("limit", "Page size", { type: "integer" })],
      responses: { 200: success({ type: "object", properties: { items: { type: "array", items: ref("Invoice") }, summary: { type: "object", additionalProperties: true }, total: { type: "integer" }, page: { type: "integer" }, totalPages: { type: "integer" } } }), ...errors([401, 403, 422, 500]) },
    },
  },
  "/api/invoices/export": {
    get: { tags: ["Billing"], summary: "Download the filtered invoice list as CSV", parameters: [q("status", "Comma separated statuses"), q("branchId", "Admin only"), q("q", "Search"), q("from", "From date"), q("to", "To date")], responses: { 200: { description: "CSV file", content: { "text/csv": { schema: { type: "string" } } } }, ...errors([401, 403, 422, 500]) } },
  },
  "/api/invoices/{id}": {
    get: { tags: ["Billing"], summary: "Invoice detail with items, payments and refunds", parameters: [pathId()], responses: { 200: success(envelope("invoice", ref("Invoice"))), ...commonErrorRefs() } },
  },
  "/api/invoices/{id}/payments": {
    post: {
      tags: ["Billing"], summary: "Record a (partial) payment. Overpayment is rejected with 422 INVALID_PAYMENT.",
      parameters: [pathId()], requestBody: reqBody(ref("PaymentRequest")),
      responses: { 201: success(envelope("invoice", ref("Invoice"))), ...commonErrorRefs() },
    },
  },
  "/api/invoices/{id}/refunds": {
    post: {
      tags: ["Billing"], summary: "Issue a refund (cannot exceed the net collected amount).",
      parameters: [pathId()], requestBody: reqBody(ref("RefundRequest")),
      responses: { 201: success(envelope("invoice", ref("Invoice"))), ...commonErrorRefs() },
    },
  },
  "/api/invoices/{id}/discount": {
    post: {
      tags: ["Billing"], summary: "Apply or change a discount (only before any payment is recorded; reason required for a non-zero discount).",
      parameters: [pathId()], requestBody: reqBody(ref("DiscountRequest")),
      responses: { 200: success(envelope("invoice", ref("Invoice"))), ...commonErrorRefs() },
    },
  },
  "/api/invoices/{id}/cancel": {
    post: {
      tags: ["Billing"], summary: "Cancel an invoice. If payments were collected, refundMethod is required and the full net paid amount is refunded atomically.",
      parameters: [pathId()], requestBody: reqBody(ref("CancelInvoiceRequest")),
      responses: { 200: success(envelope("invoice", ref("Invoice"))), ...commonErrorRefs() },
    },
  },
  "/api/finance/summary": {
    get: {
      tags: ["Billing"], summary: "Finance summary for a date range (defaults to the last 30 days)",
      parameters: [q("branchId", "Admin only"), q("from", "YYYY-MM-DD"), q("to", "YYYY-MM-DD")],
      responses: { 200: success({ type: "object", properties: { range: { type: "object", additionalProperties: true }, totals: { type: "object", additionalProperties: true }, byMethod: { type: "array", items: { type: "object", additionalProperties: true } }, daily: { type: "array", items: { type: "object", additionalProperties: true } } } }), ...errors([401, 403, 422, 500]) },
    },
  },

  // -------------------------------------------------------------------------
  // Management
  // -------------------------------------------------------------------------
  "/api/dashboard": {
    get: {
      tags: ["Management"], summary: "Operational + financial dashboard (admin all branches; reception own branch)",
      parameters: [q("branchId", "Admin only"), q("range", "Trend window in days: 7 or 30", { type: "string", enum: ["7", "30"] })],
      responses: { 200: success({ type: "object", additionalProperties: true }), ...errors([401, 403, 500]) },
    },
  },
  "/api/admin/audit-logs": {
    get: {
      tags: ["Management"], summary: "Audit trail (admin only)",
      parameters: [q("entityType", "Appointment, Invoice, LabOrder, Patient, User, …"), q("action", "Action code, e.g. PAYMENT_RECORDED"), q("actorId", "Actor user id"), q("branchId", "Branch id"), q("q", "Search summary / actor / reason"), q("page", "Page", { type: "integer" }), q("limit", "Page size (<=100)", { type: "integer" })],
      responses: { 200: success({ type: "object", properties: { items: { type: "array", items: { type: "object", additionalProperties: true } }, total: { type: "integer" }, page: { type: "integer" }, totalPages: { type: "integer" } } }), ...errors([401, 403, 500]) },
    },
  },
  "/api/notifications": {
    get: { tags: ["Notifications"], summary: "My notifications (latest 40) and unread count", parameters: [q("unread", "Set to 1 for unread only", { type: "string", enum: ["1"] })], responses: { 200: success({ type: "object", properties: { items: { type: "array", items: ref("Notification") }, unreadCount: { type: "integer" } } }), ...errors([401, 500]) } },
  },
  "/api/notifications/{id}/read": {
    post: { tags: ["Notifications"], summary: "Mark one of my notifications as read", parameters: [pathId()], responses: { 200: success({ type: "object", properties: { success: { type: "boolean" }, unreadCount: { type: "integer" } } }), ...errors([401, 500]) } },
  },
  "/api/notifications/read-all": {
    post: { tags: ["Notifications"], summary: "Mark all my notifications as read", responses: { 200: success({ type: "object", properties: { success: { type: "boolean" }, updated: { type: "integer" }, unreadCount: { type: "integer" } } }), ...errors([401, 500]) } },
  },
  "/api/admin/users": {
    get: { tags: ["Admin"], summary: "List staff accounts (admin)", responses: { 200: success(envelope("staff", { type: "array", items: { type: "object", additionalProperties: true } })), ...errors([401, 403, 500]) } },
    post: { tags: ["Admin"], summary: "Create a staff account (admin). Creates a doctor profile when role = DOCTOR.", requestBody: reqBody(ref("CreateUserRequest")), responses: { 201: success(envelope("member", { type: "object", additionalProperties: true })), ...errors([401, 403, 409, 422, 500]) } },
  },
  "/api/admin/users/{id}": {
    patch: {
      tags: ["Admin"], summary: "Update a staff account, reset password or activate/deactivate (admin). Deactivation and password reset revoke sessions.",
      parameters: [pathId()], requestBody: reqBody(ref("UpdateUserRequest")),
      responses: { 200: success(envelope("member", { type: "object", additionalProperties: true })), ...errors([401, 403, 404, 422, 500]) },
    },
  },
  "/api/admin/branches": {
    get: { tags: ["Admin"], summary: "List all branches incl. inactive (admin)", responses: { 200: success(envelope("branches", { type: "array", items: ref("Branch") })), ...errors([401, 403, 500]) } },
    post: { tags: ["Admin"], summary: "Create a branch (admin)", requestBody: reqBody(ref("CreateBranchRequest")), responses: { 201: success(envelope("branch", ref("Branch"))), ...errors([401, 403, 409, 422, 500]) } },
  },
  "/api/admin/branches/{id}": {
    patch: {
      tags: ["Admin"], summary: "Update or deactivate a branch (admin). Branch with active staff or upcoming appointments cannot be deactivated.",
      parameters: [pathId()], requestBody: reqBody(ref("UpdateBranchRequest")),
      responses: { 200: success(envelope("branch", ref("Branch"))), ...errors([401, 403, 404, 409, 422, 500]) },
    },
  },
};

export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "MediFlow API",
    version: "1.0.0",
    description: [
      "REST API for **MediFlow**, a healthcare operations platform for multi-branch consultation & diagnostic centres.",
      "",
      "**Authentication** — " + bearerNote,
      "",
      "**Error format** — every non-2xx response returns `{ \"error\": { \"code\", \"message\", \"details?\" } }`.",
      "",
      "**Concurrency** — endpoints that mutate versioned records (patients, lab orders) require the `version`/`expectedVersion` you loaded and return `409 VERSION_CONFLICT` when another user changed the record first. Slot booking, queue hand-off, payments, refunds and lab transitions are additionally serialised on the server and return actionable 409/422 errors (e.g. `SLOT_TAKEN`, `CONSULTATION_IN_PROGRESS`, `PAYMENT_REQUIRED`).",
      "",
      "**Simulated integrations** — payments are recorded (no payment gateway is contacted) and email/SMS notifications are simulated through the in-app inbox.",
      "",
      "**Demo accounts** — see the project README for seeded credentials for each role.",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "Current deployment" }],
  tags: [
    { name: "Auth", description: "Sign-in, sign-out, registration and session identity" },
    { name: "Reference", description: "Public reference data" },
    { name: "Doctors", description: "Doctor profiles and consultation fees" },
    { name: "Schedules", description: "Weekly availability sessions and day-specific overrides" },
    { name: "Patients", description: "Shared patient registry with optimistic locking" },
    { name: "Appointments", description: "Availability, booking, reschedule, cancel" },
    { name: "Queue", description: "Live OPD queue, check-in and real-time updates" },
    { name: "Laboratory", description: "Diagnostic orders, sample workflow, report release" },
    { name: "Billing", description: "Invoices, payments, refunds, discounts and finance summary" },
    { name: "Management", description: "Dashboard and audit trail" },
    { name: "Notifications", description: "In-app notification inbox" },
    { name: "Admin", description: "Staff and branch administration" },
  ],
  security: [{ cookieAuth: [] }],
  components: {
    securitySchemes: {
      cookieAuth: { type: "apiKey", in: "cookie", name: "mediflow_session" },
    },
    schemas,
    responses: {},
  },
  paths,
} as const;
