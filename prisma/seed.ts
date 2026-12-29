/* eslint-disable no-console */
// Seeds MediFlow with realistic, fully fictional demo data relative to "today"
// in Asia/Dhaka. Safe to re-run: it wipes all tables first.
//
//   npm run db:seed
//
// Demo accounts (all share the password from SEED_DEMO_PASSWORD, default Demo@1234):
//   admin@mediflow.test            Administrator
//   reception.uttara@mediflow.test Receptionist (Uttara)
//   doctor.medicine@mediflow.test  Doctor — Medicine, Uttara
//   lab.uttara@mediflow.test       Lab Technician (Uttara)
//   path.uttara@mediflow.test      Pathologist (Uttara)
//   patient@mediflow.test          Patient — Rahim Uddin (PT-000001)
// Additional staff/patient accounts exist for the other branches (see README).

import fs from "node:fs";
import path from "node:path";
import { PrismaClient, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import {
  addDays,
  dhakaInstant,
  formatDate,
  formatMoney,
  formatTime,
  pad2,
  toDhakaDateString,
  todayDhaka,
} from "../src/lib/format";
import { generateSlots, type GeneratedSlot, type WeeklyWindow } from "../src/server/domain/scheduling";
import { computeBalanceDue, computeInvoiceStatus, round2 } from "../src/server/domain/billing";
import type {
  AppointmentStatus,
  InvoiceStatus,
  LabOrderStatus,
  NotificationType,
  PaymentMethod,
  ResultFlag,
  Role,
} from "../src/lib/constants";

// Load .env when DATABASE_URL is not already provided (tsx does not load it).
function loadEnvFile() {
  if (process.env.DATABASE_URL) return;
  const file = path.join(process.cwd(), ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}
loadEnvFile();

const prisma = new PrismaClient();

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || "Demo@1234";
const today = todayDhaka();
const now = new Date();
const nowMs = now.getTime();

// ---------------------------------------------------------------------------
// Deterministic helpers
// ---------------------------------------------------------------------------
function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261229);
const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length) % arr.length];
const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;
const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
const clampDate = (d: Date, min: Date, max: Date) => new Date(Math.min(Math.max(d.getTime(), min.getTime()), max.getTime()));

const METHOD_POOL: PaymentMethod[] = ["CASH", "CASH", "CASH", "BKASH", "BKASH", "CARD", "NAGAD"];
const pickMethod = (): PaymentMethod => pick(METHOD_POOL);

const counters = new Map<string, number>();
function docNo(prefix: string, instant: Date): string {
  const day = toDhakaDateString(instant).replace(/-/g, "");
  const key = `${prefix}:${day}`;
  const next = (counters.get(key) ?? 0) + 1;
  counters.set(key, next);
  return `${prefix}-${day}-${String(next).padStart(4, "0")}`;
}

// Collected rows written in bulk at the end for speed.
const auditRows: Prisma.AuditLogCreateManyInput[] = [];
const notifRows: Prisma.NotificationCreateManyInput[] = [];

interface ActorCtx {
  id: string;
  fullName: string;
  role: Role;
  branchId: string | null;
}

function addAudit(input: {
  actor: ActorCtx;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
  at: Date;
  branchId?: string | null;
  diff?: Record<string, unknown> | null;
  reason?: string | null;
}) {
  auditRows.push({
    actorId: input.actor.id,
    actorName: input.actor.fullName,
    actorRole: input.actor.role,
    branchId: input.branchId ?? input.actor.branchId ?? null,
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    summary: input.summary,
    diff: (input.diff ?? undefined) as Prisma.InputJsonValue | undefined,
    reason: input.reason ?? null,
    createdAt: input.at,
  });
}

function addNotif(
  userId: string | null | undefined,
  type: NotificationType,
  title: string,
  body: string,
  link: string | null,
  at: Date,
  readAt: Date | null = null,
) {
  if (!userId) return;
  notifRows.push({ userId, type, title, body, link, createdAt: at, readAt });
}

// ---------------------------------------------------------------------------
// Static reference data
// ---------------------------------------------------------------------------
const BRANCHES = [
  { id: "br_uttara", code: "UTTARA", name: "MediFlow Uttara", address: "House 12, Road 7, Sector 4, Uttara, Dhaka 1230", phone: "01700000101", email: "uttara@mediflow.test" },
  { id: "br_dhanmondi", code: "DHANMONDI", name: "MediFlow Dhanmondi", address: "House 45, Road 27, Dhanmondi, Dhaka 1209", phone: "01700000102", email: "dhanmondi@mediflow.test" },
  { id: "br_banani", code: "BANANI", name: "MediFlow Banani", address: "Road 11, Block C, Banani, Dhaka 1213", phone: "01700000103", email: "banani@mediflow.test" },
] as const;

interface SessionSeed {
  startTime: string;
  endTime: string;
  slotMinutes: number;
}

interface DoctorSeedDef {
  profileId: string;
  userId: string;
  name: string;
  email: string;
  specialization: string;
  qualifications: string;
  fee: number;
  bio: string;
  branchId: string;
  sessions: SessionSeed[];
}

// Visiting consultants hold daily sessions (morning and/or evening) so the demo
// always has bookable slots on any day of the week.
const DOCTORS: DoctorSeedDef[] = [
  {
    profileId: "doc_arif", userId: "usr_dr_arif", name: "Arif Hossain", email: "doctor.medicine@mediflow.test",
    specialization: "Medicine Specialist", qualifications: "MBBS, FCPS (Internal Medicine)", fee: 800,
    bio: "Consultant in Internal Medicine with a special interest in diabetes, hypertension and infectious diseases.",
    branchId: "br_uttara", sessions: [{ startTime: "08:00", endTime: "12:40", slotMinutes: 20 }, { startTime: "17:00", endTime: "21:40", slotMinutes: 20 }],
  },
  {
    profileId: "doc_farzana", userId: "usr_dr_farzana", name: "Farzana Kabir", email: "doctor.gynae@mediflow.test",
    specialization: "Gynecologist & Obstetrician", qualifications: "MBBS, FCPS (Gynae & Obs)", fee: 1000,
    bio: "Consultant gynaecologist and obstetrician with 12 years of experience in antenatal and postnatal care.",
    branchId: "br_uttara", sessions: [{ startTime: "10:00", endTime: "13:00", slotMinutes: 15 }, { startTime: "18:00", endTime: "21:00", slotMinutes: 15 }],
  },
  {
    profileId: "doc_kamrul", userId: "usr_dr_kamrul", name: "Kamrul Islam", email: "doctor.gp@mediflow.test",
    specialization: "General Physician", qualifications: "MBBS, PGT (Family Medicine)", fee: 600,
    bio: "Family physician focused on preventive care, minor procedures and chronic disease follow-up.",
    branchId: "br_uttara", sessions: [{ startTime: "08:00", endTime: "11:00", slotMinutes: 20 }, { startTime: "16:00", endTime: "19:00", slotMinutes: 20 }],
  },
  {
    profileId: "doc_tanvir", userId: "usr_dr_tanvir", name: "Tanvir Ahmed", email: "doctor.cardio@mediflow.test",
    specialization: "Cardiologist", qualifications: "MBBS, MD (Cardiology)", fee: 1500,
    bio: "Interventional cardiologist. Visiting consultant for the Dhanmondi cardiology clinic.",
    branchId: "br_dhanmondi", sessions: [{ startTime: "11:00", endTime: "14:00", slotMinutes: 20 }, { startTime: "18:00", endTime: "21:00", slotMinutes: 20 }],
  },
  {
    profileId: "doc_shirin", userId: "usr_dr_shirin", name: "Shirin Sultana", email: "doctor.pedia@mediflow.test",
    specialization: "Pediatrician", qualifications: "MBBS, FCPS (Paediatrics)", fee: 700,
    bio: "Paediatric consultant experienced in newborn care, childhood asthma and vaccination counselling.",
    branchId: "br_dhanmondi", sessions: [{ startTime: "09:30", endTime: "12:30", slotMinutes: 15 }, { startTime: "17:00", endTime: "20:00", slotMinutes: 15 }],
  },
  {
    profileId: "doc_rezaul", userId: "usr_dr_rezaul", name: "Rezaul Karim", email: "doctor.ent@mediflow.test",
    specialization: "ENT Specialist", qualifications: "MBBS, MS (ENT)", fee: 900,
    bio: "ENT surgeon and visiting consultant at Banani. Evening clinic only.",
    branchId: "br_banani", sessions: [{ startTime: "16:00", endTime: "20:00", slotMinutes: 20 }],
  },
];

interface LabTestSeed {
  id: string;
  code: string;
  name: string;
  category: string;
  sampleType: string;
  price: number;
  turnaroundHours: number;
  unit: string | null;
  referenceRange: string | null;
}

const LAB_TESTS: LabTestSeed[] = [
  { id: "test_hgb", code: "HGB", name: "Hemoglobin (Hb)", category: "Hematology", sampleType: "Whole blood (EDTA)", price: 200, turnaroundHours: 4, unit: "g/dL", referenceRange: "13.0–17.0 (M) / 12.0–15.0 (F)" },
  { id: "test_cbc", code: "CBC", name: "Complete Blood Count (CBC)", category: "Hematology", sampleType: "Whole blood (EDTA)", price: 500, turnaroundHours: 6, unit: "×10⁹/L (WBC)", referenceRange: "WBC 4.0–11.0" },
  { id: "test_fbs", code: "FBS", name: "Fasting Blood Sugar", category: "Biochemistry", sampleType: "Venous blood (fluoride)", price: 150, turnaroundHours: 3, unit: "mmol/L", referenceRange: "3.9–6.1" },
  { id: "test_rbs", code: "RBS", name: "Random Blood Sugar", category: "Biochemistry", sampleType: "Venous blood (fluoride)", price: 120, turnaroundHours: 2, unit: "mmol/L", referenceRange: "4.4–7.8" },
  { id: "test_hba1c", code: "HBA1C", name: "HbA1c (Glycated Hemoglobin)", category: "Biochemistry", sampleType: "Whole blood (EDTA)", price: 850, turnaroundHours: 24, unit: "%", referenceRange: "4.0–5.6 (non-diabetic)" },
  { id: "test_lipid", code: "LIPID", name: "Lipid Profile", category: "Biochemistry", sampleType: "Venous blood (plain)", price: 900, turnaroundHours: 12, unit: "mg/dL (Total chol.)", referenceRange: "< 200" },
  { id: "test_crea", code: "CREA", name: "Serum Creatinine", category: "Biochemistry", sampleType: "Venous blood (plain)", price: 300, turnaroundHours: 8, unit: "mg/dL", referenceRange: "0.6–1.2" },
  { id: "test_alt", code: "ALT", name: "SGPT (ALT)", category: "Biochemistry", sampleType: "Venous blood (plain)", price: 350, turnaroundHours: 8, unit: "U/L", referenceRange: "7–56" },
  { id: "test_crp", code: "CRP", name: "C-Reactive Protein (Quantitative)", category: "Biochemistry", sampleType: "Venous blood (plain)", price: 500, turnaroundHours: 6, unit: "mg/L", referenceRange: "< 5" },
  { id: "test_tsh", code: "TSH", name: "Thyroid Stimulating Hormone (TSH)", category: "Hormone", sampleType: "Venous blood (plain)", price: 700, turnaroundHours: 24, unit: "mIU/L", referenceRange: "0.4–4.0" },
  { id: "test_vitd", code: "VITD", name: "Vitamin D (25-OH)", category: "Hormone", sampleType: "Venous blood (plain)", price: 1500, turnaroundHours: 48, unit: "ng/mL", referenceRange: "30–100 sufficient" },
  { id: "test_urine", code: "URINE", name: "Urine R/M/E", category: "Urine", sampleType: "Midstream urine", price: 250, turnaroundHours: 4, unit: null, referenceRange: "Protein: absent; Glucose: absent; Pus cells 0–5/HPF" },
  { id: "test_ecg", code: "ECG", name: "ECG (12 Lead)", category: "Cardiology", sampleType: "ECG tracing", price: 400, turnaroundHours: 1, unit: null, referenceRange: "Normal sinus rhythm" },
  { id: "test_xray", code: "XRAY", name: "Chest X-Ray P/A", category: "Imaging", sampleType: "X-ray", price: 700, turnaroundHours: 4, unit: null, referenceRange: "No active cardiopulmonary lesion" },
];

interface PatientSeed {
  id: string;
  mrn: string;
  fullName: string;
  phone: string;
  email: string | null;
  userId: string | null;
  gender: "MALE" | "FEMALE" | "OTHER";
  dateOfBirth: string;
  bloodGroup: string;
  address: string;
  branchId: string;
  allergies?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
}

const PATIENTS: PatientSeed[] = [
  { id: "pat_rahim", mrn: "PT-000001", fullName: "Rahim Uddin", phone: "01711000001", email: "patient@mediflow.test", userId: "usr_patient_rahim", gender: "MALE", dateOfBirth: "1985-06-12", bloodGroup: "O+", address: "House 21, Road 5, Sector 7, Uttara, Dhaka", branchId: "br_uttara", allergies: "Penicillin", emergencyContactName: "Shirin Akter", emergencyContactPhone: "01711000101" },
  { id: "pat_fatema", mrn: "PT-000002", fullName: "Fatema Begum", phone: "01811000002", email: "patient.fatema@mediflow.test", userId: "usr_patient_fatema", gender: "FEMALE", dateOfBirth: "1990-02-25", bloodGroup: "A+", address: "House 9, Road 12, Sector 10, Uttara, Dhaka", branchId: "br_uttara", allergies: null, emergencyContactName: "Kamal Hossain", emergencyContactPhone: "01811000202" },
  { id: "pat_karim", mrn: "PT-000003", fullName: "Karim Sheikh", phone: "01911000003", email: null, userId: null, gender: "MALE", dateOfBirth: "1978-11-03", bloodGroup: "B+", address: "House 88, Road 9/A, Dhanmondi, Dhaka", branchId: "br_dhanmondi", allergies: null, emergencyContactName: "Rehana Sheikh", emergencyContactPhone: "01911000303" },
  { id: "pat_nasrin", mrn: "PT-000004", fullName: "Nasrin Akter", phone: "01611000004", email: null, userId: null, gender: "FEMALE", dateOfBirth: "1995-07-19", bloodGroup: "O-", address: "House 33, Road 14, Dhanmondi, Dhaka", branchId: "br_dhanmondi" },
  { id: "pat_malek", mrn: "PT-000005", fullName: "Abdul Malek", phone: "01511000005", email: null, userId: null, gender: "MALE", dateOfBirth: "1962-01-30", bloodGroup: "AB+", address: "Road 11, Block D, Banani, Dhaka", branchId: "br_banani", allergies: "Sulfa drugs" },
  { id: "pat_ruma", mrn: "PT-000006", fullName: "Ruma Khatun", phone: "01311000006", email: null, userId: null, gender: "FEMALE", dateOfBirth: "2001-09-14", bloodGroup: "A-", address: "House 4, Road 3, Sector 3, Uttara, Dhaka", branchId: "br_uttara" },
  { id: "pat_shahin", mrn: "PT-000007", fullName: "Shahin Alam", phone: "01711000007", email: null, userId: null, gender: "MALE", dateOfBirth: "1988-04-22", bloodGroup: "B-", address: "House 17, Road 8, Sector 6, Uttara, Dhaka", branchId: "br_uttara" },
  { id: "pat_jannatul", mrn: "PT-000008", fullName: "Jannatul Ferdous", phone: "01811000008", email: null, userId: null, gender: "FEMALE", dateOfBirth: "2016-12-05", bloodGroup: "O+", address: "House 52, Road 3, Dhanmondi, Dhaka", branchId: "br_dhanmondi", emergencyContactName: "Mahmuda Ferdous", emergencyContactPhone: "01811000808" },
  { id: "pat_mizanur", mrn: "PT-000009", fullName: "Mizanur Rahman", phone: "01911000009", email: null, userId: null, gender: "MALE", dateOfBirth: "1970-03-17", bloodGroup: "A+", address: "House 7, Road 11, Banani, Dhaka", branchId: "br_banani" },
  { id: "pat_selina", mrn: "PT-000010", fullName: "Selina Parvin", phone: "01611000010", email: null, userId: null, gender: "FEMALE", dateOfBirth: "1983-08-08", bloodGroup: "B+", address: "House 61, Road 8, Dhanmondi, Dhaka", branchId: "br_dhanmondi" },
  { id: "pat_tanjila", mrn: "PT-000011", fullName: "Tanjila Rahman", phone: "01511000011", email: null, userId: null, gender: "FEMALE", dateOfBirth: "1998-10-21", bloodGroup: "O+", address: "House 14, Road 1, Sector 1, Uttara, Dhaka", branchId: "br_uttara" },
  { id: "pat_hasib", mrn: "PT-000012", fullName: "Hasibul Hasan", phone: "01311000012", email: null, userId: null, gender: "MALE", dateOfBirth: "1993-05-02", bloodGroup: "AB-", address: "House 29, Road 6, Sector 9, Uttara, Dhaka", branchId: "br_uttara" },
];

const NOTES = [
  "Patient presents with mild fever and sore throat for 3 days. No breathing difficulty. Advised rest, fluids and paracetamol as needed.",
  "Known hypertensive on amlodipine 5 mg; BP today 138/86. Adhering to low-salt diet. Continue current medication and review in 1 month.",
  "Complains of epigastric pain after meals and bloating for 2 weeks. Advised dietary modification and omeprazole for 14 days.",
  "Routine follow-up for type 2 diabetes. Reports reviewed; HbA1c trending down with lifestyle changes. Continue metformin.",
  "Seasonal allergic rhinitis with sneezing and nasal congestion. Started intranasal steroid spray and antihistamine; avoid dust exposure.",
  "Child brought with cough and runny nose for 2 days; chest clear, no wheeze. Advised steam inhalation, fluids and paracetamol syrup.",
];
const DIAGNOSES = [
  "Acute pharyngitis",
  "Essential hypertension — controlled",
  "Functional dyspepsia",
  "Type 2 diabetes mellitus — follow-up",
  "Allergic rhinitis",
  "Acute upper respiratory tract infection",
];

// ---------------------------------------------------------------------------
// Context types built during seeding
// ---------------------------------------------------------------------------
interface DoctorCtx extends DoctorSeedDef {
  branchName: string;
  weekly: WeeklyWindow[];
  actor: ActorCtx;
}
interface PatientCtx {
  id: string;
  mrn: string;
  fullName: string;
  phone: string;
  userId: string | null;
  branchId: string;
}
interface LabTestCtx {
  id: string;
  code: string;
  name: string;
  price: number;
  unit: string | null;
  referenceRange: string | null;
}

let ACTORS: Record<string, ActorCtx> = {};
let DOCTOR_BY_ID: Record<string, DoctorCtx> = {};
let PATIENT_BY_ID: Record<string, PatientCtx> = {};
let TEST_BY_ID: Record<string, LabTestCtx> = {};
let USER_ID_BY_EMAIL: Record<string, string> = {};
const BRANCH_NAME: Record<string, string> = Object.fromEntries(BRANCHES.map((b) => [b.id, b.name]));
const RECEPTION_BY_BRANCH: Record<string, ActorCtx> = {};

// ---------------------------------------------------------------------------
// Reset
// ---------------------------------------------------------------------------
async function resetDatabase() {
  console.log("• Clearing existing data…");
  await prisma.$transaction([
    prisma.auditLog.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.refund.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.invoiceItem.deleteMany(),
    prisma.invoice.deleteMany(),
    prisma.labOrderItem.deleteMany(),
    prisma.labOrder.deleteMany(),
    prisma.appointment.deleteMany(),
    prisma.scheduleOverride.deleteMany(),
    prisma.doctorSchedule.deleteMany(),
    prisma.labTest.deleteMany(),
    prisma.doctorProfile.deleteMany(),
    prisma.session.deleteMany(),
    prisma.patient.deleteMany(),
    prisma.user.deleteMany(),
    prisma.branch.deleteMany(),
  ]);
}

// ---------------------------------------------------------------------------
// Core reference data
// ---------------------------------------------------------------------------
async function seedCore() {
  console.log("• Seeding branches, staff, doctors, patients, lab catalogue…");
  await prisma.branch.createMany({ data: BRANCHES.map((b) => ({ ...b })) });

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const sinceDate = addDays(today, -120);

  const staff: { id: string; email: string; fullName: string; role: Role; branchId: string | null; phone: string | null }[] = [
    { id: "usr_admin", email: "admin@mediflow.test", fullName: "Nusrat Jahan", role: "ADMIN", branchId: null, phone: "01700000001" },
    { id: "usr_reception_uttara", email: "reception.uttara@mediflow.test", fullName: "Farhana Akter", role: "RECEPTIONIST", branchId: "br_uttara", phone: "01700000011" },
    { id: "usr_reception_dhanmondi", email: "reception.dhanmondi@mediflow.test", fullName: "Sadia Islam", role: "RECEPTIONIST", branchId: "br_dhanmondi", phone: "01700000012" },
    { id: "usr_reception_banani", email: "reception.banani@mediflow.test", fullName: "Rumana Haque", role: "RECEPTIONIST", branchId: "br_banani", phone: "01700000013" },
    { id: "usr_lab_uttara", email: "lab.uttara@mediflow.test", fullName: "Rakib Hasan", role: "LAB_TECHNICIAN", branchId: "br_uttara", phone: "01700000021" },
    { id: "usr_lab_dhanmondi", email: "lab.dhanmondi@mediflow.test", fullName: "Mim Akter", role: "LAB_TECHNICIAN", branchId: "br_dhanmondi", phone: "01700000022" },
    { id: "usr_path_uttara", email: "path.uttara@mediflow.test", fullName: "Salma Khatun", role: "PATHOLOGIST", branchId: "br_uttara", phone: "01700000031" },
    { id: "usr_path_dhanmondi", email: "path.dhanmondi@mediflow.test", fullName: "Habibur Rahman", role: "PATHOLOGIST", branchId: "br_dhanmondi", phone: "01700000032" },
    { id: "usr_patient_rahim", email: "patient@mediflow.test", fullName: "Rahim Uddin", role: "PATIENT", branchId: null, phone: "01711000001" },
    { id: "usr_patient_fatema", email: "patient.fatema@mediflow.test", fullName: "Fatema Begum", role: "PATIENT", branchId: null, phone: "01811000002" },
    ...DOCTORS.map((d) => ({ id: d.userId, email: d.email, fullName: d.name, role: "DOCTOR" as Role, branchId: d.branchId, phone: null })),
  ];

  await prisma.user.createMany({
    data: staff.map((s) => ({
      id: s.id,
      email: s.email,
      passwordHash,
      fullName: s.fullName,
      phone: s.phone,
      role: s.role,
      branchId: s.branchId,
      createdAt: dhakaInstant(addDays(sinceDate, randInt(0, 20)), "10:00"),
    })),
  });
  USER_ID_BY_EMAIL = Object.fromEntries(staff.map((s) => [s.email, s.id]));

  ACTORS = Object.fromEntries(
    staff
      .filter((s) => s.role !== "PATIENT")
      .map((s) => [s.id, { id: s.id, fullName: s.fullName, role: s.role, branchId: s.branchId }]),
  );
  // Friendlier aliases
  ACTORS.admin = ACTORS.usr_admin;
  ACTORS.receptionUttara = ACTORS.usr_reception_uttara;
  ACTORS.receptionDhanmondi = ACTORS.usr_reception_dhanmondi;
  ACTORS.receptionBanani = ACTORS.usr_reception_banani;
  ACTORS.labUttara = ACTORS.usr_lab_uttara;
  ACTORS.labDhanmondi = ACTORS.usr_lab_dhanmondi;
  ACTORS.pathUttara = ACTORS.usr_path_uttara;
  ACTORS.pathDhanmondi = ACTORS.usr_path_dhanmondi;
  ACTORS.patientRahim = { id: "usr_patient_rahim", fullName: "Rahim Uddin", role: "PATIENT", branchId: null };
  ACTORS.patientFatema = { id: "usr_patient_fatema", fullName: "Fatema Begum", role: "PATIENT", branchId: null };
  RECEPTION_BY_BRANCH.br_uttara = ACTORS.receptionUttara;
  RECEPTION_BY_BRANCH.br_banani = ACTORS.receptionBanani;
  RECEPTION_BY_BRANCH.br_dhanmondi = ACTORS.receptionDhanmondi;

  // Doctors + profiles + weekly schedules (every day of the week)
  for (const d of DOCTORS) {
    await prisma.doctorProfile.create({
      data: {
        id: d.profileId,
        userId: d.userId,
        specialization: d.specialization,
        qualifications: d.qualifications,
        consultationFee: d.fee,
        bio: d.bio,
        isAcceptingAppointments: true,
      },
    });
    for (let day = 0; day < 7; day++) {
      for (const session of d.sessions) {
        await prisma.doctorSchedule.create({
          data: {
            doctorId: d.profileId,
            branchId: d.branchId,
            dayOfWeek: day,
            startTime: session.startTime,
            endTime: session.endTime,
            slotMinutes: session.slotMinutes,
          },
        });
      }
    }
  }
  const scheduleRows = await prisma.doctorSchedule.findMany({ where: { isActive: true } });
  for (const d of DOCTORS) {
    DOCTOR_BY_ID[d.profileId] = {
      ...d,
      branchName: BRANCH_NAME[d.branchId],
      actor: ACTORS[d.userId],
      weekly: scheduleRows
        .filter((s) => s.doctorId === d.profileId)
        .map((s) => ({ id: s.id, dayOfWeek: s.dayOfWeek, startTime: s.startTime, endTime: s.endTime, slotMinutes: s.slotMinutes, isActive: s.isActive, branchId: s.branchId })),
    };
  }

  // Lab test catalogue
  await prisma.labTest.createMany({
    data: LAB_TESTS.map((t) => ({ ...t })),
  });
  TEST_BY_ID = Object.fromEntries(LAB_TESTS.map((t) => [t.id, { id: t.id, code: t.code, name: t.name, price: t.price, unit: t.unit, referenceRange: t.referenceRange }]));

  // Patients
  for (let i = 0; i < PATIENTS.length; i++) {
    const p = PATIENTS[i];
    await prisma.patient.create({
      data: {
        id: p.id,
        mrn: p.mrn,
        userId: p.userId,
        fullName: p.fullName,
        phone: p.phone,
        email: p.email,
        gender: p.gender,
        dateOfBirth: p.dateOfBirth,
        bloodGroup: p.bloodGroup,
        address: p.address,
        emergencyContactName: p.emergencyContactName ?? null,
        emergencyContactPhone: p.emergencyContactPhone ?? null,
        allergies: p.allergies ?? null,
        registrationBranchId: p.branchId,
        createdById: RECEPTION_BY_BRANCH[p.branchId]?.id ?? null,
        createdAt: dhakaInstant(addDays(sinceDate, -randInt(30, 250)), "11:00"),
      },
    });
    PATIENT_BY_ID[p.id] = { id: p.id, mrn: p.mrn, fullName: p.fullName, phone: p.phone, userId: p.userId, branchId: p.branchId };
  }
}

// ---------------------------------------------------------------------------
// Appointment + invoice seeding helper
// ---------------------------------------------------------------------------
type PaymentPlan = "PAID" | "UNPAID" | "PARTIAL" | "CANCELLED" | "REFUNDED";

interface AppointmentSeedSpec {
  patient: PatientCtx;
  doctor: DoctorCtx;
  date: string;
  slot: GeneratedSlot;
  tokenNumber: number;
  status: AppointmentStatus;
  createdAt: Date;
  bookedBy: ActorCtx;
  paymentPlan: PaymentPlan;
  checkedInAt?: Date | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  cancelledAt?: Date | null;
  cancelledBy?: ActorCtx | null;
  cancelReason?: string | null;
  notes?: string | null;
  diagnosis?: string | null;
  followUpDate?: string | null;
  notify?: boolean;
  unreadToday?: boolean;
}

async function createSeededAppointment(spec: AppointmentSeedSpec): Promise<{ appointmentId: string; invoiceId: string; invoiceNumber: string }> {
  const { patient, doctor, slot } = spec;
  const fee = doctor.fee;
  const isCancelled = spec.status === "CANCELLED";
  const isNoShow = spec.status === "NO_SHOW";

  // --- appointment row
  const appointment = await prisma.appointment.create({
    data: {
      appointmentDate: spec.date,
      slotStart: slot.slotStart,
      slotEnd: slot.slotEnd,
      tokenNumber: spec.tokenNumber,
      status: spec.status,
      patientId: patient.id,
      doctorId: doctor.profileId,
      branchId: doctor.branchId,
      chiefComplaint: null,
      bookedById: spec.bookedBy.id,
      checkedInAt: spec.checkedInAt ?? null,
      consultationStartedAt: spec.startedAt ?? null,
      completedAt: spec.completedAt ?? null,
      cancelledAt: spec.cancelledAt ?? (isCancelled || isNoShow ? (spec.cancelledAt ?? null) : null),
      cancelledById: spec.cancelledBy?.id ?? null,
      cancellationReason: spec.cancelReason ?? null,
      needsRescheduleReason: null,
      consultationNotes: spec.notes ?? null,
      diagnosis: spec.diagnosis ?? null,
      followUpDate: spec.followUpDate ?? null,
      version: spec.status === "SCHEDULED" ? 1 : 2,
      createdAt: spec.createdAt,
    },
  });

  // --- invoice
  const invoiceCreatedAt = spec.createdAt;
  let status: InvoiceStatus;
  let paidAmount = 0;
  let refundedAmount = 0;
  let cancellationReason: string | null = null;
  let cancelledAt: Date | null = null;
  let cancelledById: string | null = null;

  if (spec.paymentPlan === "PAID") {
    paidAmount = fee;
    status = computeInvoiceStatus({ total: fee, paidAmount, cancelled: false });
  } else if (spec.paymentPlan === "PARTIAL") {
    paidAmount = round2(fee / 2);
    status = computeInvoiceStatus({ total: fee, paidAmount, cancelled: false });
  } else if (spec.paymentPlan === "UNPAID") {
    paidAmount = 0;
    status = computeInvoiceStatus({ total: fee, paidAmount, cancelled: false });
  } else {
    status = "CANCELLED";
    cancellationReason = spec.paymentPlan === "REFUNDED" ? "Service cancelled — full refund issued" : (spec.cancelReason ?? "Appointment cancelled");
    cancelledAt = spec.cancelledAt ?? spec.createdAt;
    cancelledById = spec.cancelledBy?.id ?? spec.bookedBy.id;
    if (spec.paymentPlan === "REFUNDED") refundedAmount = fee;
  }

  const invoiceNumber = docNo("INV", invoiceCreatedAt);
  const invoice = await prisma.invoice.create({
    data: {
      invoiceNumber,
      patientId: patient.id,
      branchId: doctor.branchId,
      appointmentId: appointment.id,
      status,
      subtotal: fee,
      discountAmount: 0,
      total: fee,
      paidAmount,
      refundedAmount,
      cancellationReason,
      cancelledAt,
      cancelledById,
      createdById: spec.bookedBy.id,
      createdAt: invoiceCreatedAt,
      items: {
        create: [
          {
            description: `Consultation — Dr. ${doctor.name} (${doctor.specialization})`,
            sourceType: "CONSULTATION",
            quantity: 1,
            unitPrice: fee,
            lineTotal: fee,
          },
        ],
      },
    },
  });

  // --- payment / refund rows
  const reception = RECEPTION_BY_BRANCH[doctor.branchId];
  let paidAt: Date | null = null;
  let method: PaymentMethod | null = null;
  if (spec.paymentPlan === "PAID" || spec.paymentPlan === "PARTIAL" || spec.paymentPlan === "REFUNDED") {
    const amount = spec.paymentPlan === "PARTIAL" ? round2(fee / 2) : fee;
    method = pickMethod();
    const preferred = spec.checkedInAt ? addMinutes(spec.checkedInAt, -randInt(6, 15)) : addMinutes(spec.createdAt, randInt(10, 40));
    paidAt = clampDate(preferred, addMinutes(spec.createdAt, 1), addMinutes(now, -1));
    await prisma.payment.create({
      data: {
        receiptNumber: docNo("RCP", paidAt),
        invoiceId: invoice.id,
        amount,
        method,
        reference: method === "CASH" ? null : `${method}-${randInt(100000, 999999)}`,
        note: null,
        receivedById: reception.id,
        paidAt,
      },
    });
  }

  let refundAt: Date | null = null;
  if (spec.paymentPlan === "REFUNDED") {
    refundAt = clampDate(addMinutes(spec.cancelledAt ?? spec.createdAt, 45), addMinutes(paidAt!, 5), addMinutes(now, -1));
    await prisma.refund.create({
      data: {
        refundNumber: docNo("RFD", refundAt),
        invoiceId: invoice.id,
        amount: fee,
        reason: "Patient cancelled before consultation — full refund",
        method: method!,
        refundedById: reception.id,
        refundedAt: refundAt,
      },
    });
  }

  // --- audit trail
  const whenLabel = `${formatDate(spec.date, "weekday")} at ${formatTime(slot.slotStart)}`;
  addAudit({
    actor: spec.bookedBy, entityType: "Appointment", entityId: appointment.id, action: "BOOK", at: spec.createdAt,
    branchId: doctor.branchId,
    summary: `Booked ${patient.fullName} (${patient.mrn}) with Dr. ${doctor.name} on ${whenLabel} — token #${spec.tokenNumber}`,
    diff: { status: { from: null, to: "SCHEDULED" }, tokenNumber: { from: null, to: spec.tokenNumber } },
  });
  if (paidAt) {
    addAudit({
      actor: reception, entityType: "Invoice", entityId: invoice.id, action: "PAYMENT_RECORDED", at: paidAt,
      branchId: doctor.branchId,
      summary: `Recorded payment ${formatMoney(spec.paymentPlan === "PARTIAL" ? round2(fee / 2) : fee, { exact: true })} via ${method} for ${invoiceNumber} — ${patient.fullName}`,
      diff: { paidAmount: { from: 0, to: paidAmount }, status: { from: "UNPAID", to: status === "CANCELLED" ? "PAID" : status } },
    });
  }
  if (refundAt) {
    addAudit({
      actor: reception, entityType: "Invoice", entityId: invoice.id, action: "REFUND_ISSUED", at: refundAt,
      branchId: doctor.branchId, reason: "Patient cancelled before consultation",
      summary: `Refunded ${formatMoney(fee, { exact: true })} via ${method} for ${invoiceNumber}: Patient cancelled before consultation`,
    });
  }
  if (spec.checkedInAt) {
    addAudit({
      actor: reception, entityType: "Appointment", entityId: appointment.id, action: "CHECK_IN", at: spec.checkedInAt,
      branchId: doctor.branchId,
      summary: `Checked in ${patient.fullName} (token #${spec.tokenNumber}) for Dr. ${doctor.name}`,
      diff: { status: { from: "SCHEDULED", to: "CHECKED_IN" } },
    });
  }
  if (spec.startedAt) {
    addAudit({
      actor: doctor.actor, entityType: "Appointment", entityId: appointment.id, action: "START_CONSULTATION", at: spec.startedAt,
      branchId: doctor.branchId,
      summary: `Called token #${spec.tokenNumber} ${patient.fullName} for Dr. ${doctor.name}`,
      diff: { status: { from: "CHECKED_IN", to: "IN_CONSULTATION" } },
    });
  }
  if (spec.completedAt) {
    addAudit({
      actor: doctor.actor, entityType: "Appointment", entityId: appointment.id, action: "COMPLETE_CONSULTATION", at: spec.completedAt,
      branchId: doctor.branchId,
      summary: `Completed consultation for ${patient.fullName} (token #${spec.tokenNumber}) — Dr. ${doctor.name}`,
      diff: { status: { from: "IN_CONSULTATION", to: "COMPLETED" } },
    });
  }
  if (isCancelled || isNoShow) {
    addAudit({
      actor: spec.cancelledBy ?? reception, entityType: "Appointment", entityId: appointment.id, action: isNoShow ? "MARK_NO_SHOW" : "CANCEL",
      at: spec.cancelledAt ?? spec.createdAt, branchId: doctor.branchId, reason: spec.cancelReason ?? null,
      summary: isNoShow
        ? `Marked token #${spec.tokenNumber} ${patient.fullName} as no-show (Dr. ${doctor.name})`
        : `Cancelled appointment for ${patient.fullName} with Dr. ${doctor.name} on ${whenLabel}: ${spec.cancelReason ?? "Cancelled"}`,
      diff: { status: { from: "SCHEDULED", to: spec.status } },
    });
  }

  // --- notifications for portal-linked patients
  const oldEnough = (d: Date) => d.getTime() < dhakaInstant(today, "00:00").getTime();
  const readAtFor = (d: Date) => (oldEnough(d) ? addMinutes(d, 180) : null);
  if (spec.notify !== false) {
    addNotif(
      patient.userId, "APPOINTMENT_BOOKED", "Appointment confirmed",
      `Dr. ${doctor.name} · ${whenLabel} · ${BRANCH_NAME[doctor.branchId]}. Your token is #${spec.tokenNumber}. Please arrive 10 minutes early.`,
      "/portal/appointments", spec.createdAt, readAtFor(spec.createdAt),
    );
    if (paidAt && method) {
      addNotif(
        patient.userId, "PAYMENT_RECEIVED", "Payment received",
        `We received ${formatMoney(spec.paymentPlan === "PARTIAL" ? round2(fee / 2) : fee, { exact: true })} (${method}) for invoice ${invoiceNumber}.${paidAmount < fee ? ` Remaining balance: ${formatMoney(computeBalanceDue(fee, paidAmount), { exact: true })}.` : " The invoice is now fully paid."}`,
        "/portal/invoices", paidAt, readAtFor(paidAt),
      );
    }
    if (spec.paymentPlan === "CANCELLED") {
      addNotif(
        patient.userId, "APPOINTMENT_CANCELLED", "Appointment cancelled",
        `Your appointment with Dr. ${doctor.name} on ${whenLabel} was cancelled.`,
        "/portal/appointments", spec.cancelledAt ?? spec.createdAt, readAtFor(spec.cancelledAt ?? spec.createdAt),
      );
    }
  }

  return { appointmentId: appointment.id, invoiceId: invoice.id, invoiceNumber };
}

/** Picks `count` slots spread across the day's slots, returned in chronological order. */
function spreadSlots(slots: GeneratedSlot[], count: number): GeneratedSlot[] {
  if (slots.length <= count) return [...slots];
  const chosen: GeneratedSlot[] = [];
  const step = (slots.length - 1) / Math.max(1, count - 1);
  const used = new Set<number>();
  for (let i = 0; i < count; i++) {
    let idx = Math.round(i * step);
    while (used.has(idx) && idx < slots.length - 1) idx += 1;
    while (used.has(idx) && idx > 0) idx -= 1;
    used.add(idx);
    chosen.push(slots[idx]);
  }
  return chosen.sort((a, b) => a.slotStart.getTime() - b.slotStart.getTime());
}

const ALL_DOCTORS = () => DOCTORS.map((d) => DOCTOR_BY_ID[d.profileId]);
const PATIENT_POOL = () => PATIENTS.map((p) => PATIENT_BY_ID[p.id]);

// ---------------------------------------------------------------------------
// Historical completed visits (last 14 days) — drives dashboard & finance trends
// ---------------------------------------------------------------------------
async function seedHistory() {
  console.log("• Seeding the last 14 days of completed visits, invoices and payments…");
  const pool = PATIENT_POOL().filter((p) => p.id !== "pat_rahim" && p.id !== "pat_fatema");

  for (let offset = -14; offset <= -1; offset++) {
    const date = addDays(today, offset);
    const doctors = ALL_DOCTORS();
    for (let di = 0; di < doctors.length; di++) {
      const doctor = doctors[di];
      const slots = generateSlots(date, doctor.weekly, null);
      if (slots.length === 0) continue;
      const count = doctor.profileId === "doc_arif" ? 3 : 2;
      const chosen = spreadSlots(slots, count);

      for (let k = 0; k < chosen.length; k++) {
        const slot = chosen[k];
        const patient = pick(pool);
        const created = addMinutes(slot.slotStart, -randInt(60 * 18, 60 * 80));
        const startedAt = addMinutes(slot.slotStart, randInt(2, 6));
        const completedAt = addMinutes(startedAt, randInt(11, 20));
        const checkedInAt = addMinutes(startedAt, -randInt(8, 20));

        // A few outstanding / partially paid completed visits so finance data is realistic.
        let plan: PaymentPlan = "PAID";
        const roll = rand();
        if (roll < 0.06) plan = "UNPAID";
        else if (roll < 0.12) plan = "PARTIAL";

        // Two cancelled-and-refunded visits for the refund trail.
        const isRefundDemo = offset === -2 && di === 0 && k === 1;
        const isCancelledDemo = offset === -4 && di === 3 && k === 0;

        if (isRefundDemo || isCancelledDemo) {
          const cancelledAt = addMinutes(slot.slotStart, -randInt(90, 240));
          await createSeededAppointment({
            patient, doctor, date, slot, tokenNumber: k + 1,
            status: "CANCELLED",
            createdAt: created, bookedBy: RECEPTION_BY_BRANCH[doctor.branchId],
            paymentPlan: isRefundDemo ? "REFUNDED" : "CANCELLED",
            cancelledAt, cancelledBy: ACTORS.patientRahim, cancelReason: isRefundDemo ? "Patient cancelled — travel plan changed" : "Doctor emergency — slot released",
            notify: false,
          });
          continue;
        }

        const noteIdx = Math.floor(rand() * NOTES.length);
        await createSeededAppointment({
          patient, doctor, date, slot, tokenNumber: k + 1,
          status: "COMPLETED",
          createdAt: created,
          bookedBy: di % 3 === 0 ? ACTORS.admin : RECEPTION_BY_BRANCH[doctor.branchId],
          paymentPlan: plan,
          checkedInAt, startedAt, completedAt,
          notes: NOTES[noteIdx],
          diagnosis: DIAGNOSES[noteIdx],
          followUpDate: rand() < 0.35 ? addDays(date, randInt(7, 21)) : null,
          notify: false,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Today's live state (time-aware around the moment the seed runs)
// ---------------------------------------------------------------------------
async function seedToday() {
  console.log("• Seeding today's live schedule and queues…");
  const doctors = ALL_DOCTORS();
  const pool = PATIENT_POOL().filter((p) => p.id !== "pat_rahim" && p.id !== "pat_fatema");
  const rahim = PATIENT_BY_ID.pat_rahim;
  const fatema = PATIENT_BY_ID.pat_fatema;
  const cancelReasons = ["Feeling better — will rebook if needed", "Personal emergency", "Out of town", "Chose another consultant"];

  for (let di = 0; di < doctors.length; di++) {
    const doctor = doctors[di];
    const isDemoDoctor = doctor.profileId === "doc_arif";
    const slots = generateSlots(today, doctor.weekly, null);
    if (slots.length === 0) continue;

    const activeIdx = (() => {
      for (let i = slots.length - 1; i >= 0; i--) {
        const s = slots[i];
        if (s.slotStart.getTime() <= nowMs && nowMs < s.slotEnd.getTime() + 18 * 60_000) return i;
      }
      return -1;
    })();

    type Entry = { slot: GeneratedSlot; status: AppointmentStatus; patient: PatientCtx; noteIdx?: number };
    const entries: Entry[] = [];
    const usedIdx = new Set<number>();
    if (activeIdx >= 0) usedIdx.add(activeIdx);

    const completedPool = slots.filter((s, i) => i !== activeIdx && s.slotEnd.getTime() + 22 * 60_000 <= nowMs);
    const completedCount = isDemoDoctor ? Math.min(3, completedPool.length) : Math.min(di === 3 || di === 4 ? 2 : 1, completedPool.length);
    for (const slot of spreadSlots(completedPool, completedCount)) {
      const idx = slots.indexOf(slot);
      usedIdx.add(idx);
      entries.push({ slot, status: "COMPLETED", patient: pick(pool), noteIdx: Math.floor(rand() * NOTES.length) });
    }

    // One no-show on an earlier unused slot.
    const earlierUnused = slots.filter((s, i) => s.slotEnd.getTime() + 20 * 60_000 <= nowMs && !usedIdx.has(i));
    if (earlierUnused.length > 0 && (isDemoDoctor || di % 2 === 0)) {
      const slot = earlierUnused[0];
      usedIdx.add(slots.indexOf(slot));
      entries.push({ slot, status: "NO_SHOW", patient: pick(pool) });
    }

    if (activeIdx >= 0) {
      const slot = slots[activeIdx];
      const startedAt = clampDate(addMinutes(now, -randInt(3, 10)), slot.slotStart, now);
      void startedAt;
      entries.push({ slot, status: "IN_CONSULTATION", patient: isDemoDoctor ? pick(pool) : pick(pool) });
    }

    const upcoming = slots.filter((s, i) => s.slotEnd.getTime() > nowMs && !usedIdx.has(i));
    const checkedInCount = isDemoDoctor ? Math.min(3, upcoming.length) : Math.min(1, upcoming.length);
    for (let k = 0; k < checkedInCount; k++) {
      const slot = upcoming[k];
      usedIdx.add(slots.indexOf(slot));
      entries.push({ slot, status: "CHECKED_IN", patient: isDemoDoctor && k === 0 ? rahim : pick(pool) });
    }
    const scheduledCount = isDemoDoctor ? 4 : 2;
    let taken = 0;
    for (const slot of upcoming) {
      if (taken >= scheduledCount) break;
      if (usedIdx.has(slots.indexOf(slot))) continue;
      usedIdx.add(slots.indexOf(slot));
      entries.push({ slot, status: "SCHEDULED", patient: pick(pool) });
      taken += 1;
    }
    // One future cancellation for the demo doctor.
    if (isDemoDoctor) {
      const next = upcoming.find((s) => !usedIdx.has(slots.indexOf(s)));
      if (next) {
        usedIdx.add(slots.indexOf(next));
        entries.push({ slot: next, status: "CANCELLED", patient: pick(pool) });
      }
      const last = upcoming.find((s) => !usedIdx.has(slots.indexOf(s)));
      if (last) {
        usedIdx.add(slots.indexOf(last));
        entries.push({ slot: last, status: "SCHEDULED", patient: pick(pool) });
      }
    }

    entries.sort((a, b) => a.slot.slotStart.getTime() - b.slot.slotStart.getTime());
    const total = entries.length;
    let scheduledSeen = 0;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const token = i + 1;
      const slot = e.slot;
      const createdAt = new Date(Math.min(nowMs - (total - token + 1) * 47 * 60_000, slot.slotStart.getTime() - 95 * 60_000));

      let plan: PaymentPlan;
      if (e.status === "COMPLETED" || e.status === "IN_CONSULTATION" || e.status === "CHECKED_IN") {
        plan = "PAID";
      } else if (e.status === "CANCELLED") {
        plan = "CANCELLED";
      } else if (e.status === "NO_SHOW") {
        plan = "UNPAID";
      } else {
        const cycle: PaymentPlan[] = ["UNPAID", "PAID", "PARTIAL", "UNPAID", "PAID"];
        plan = cycle[scheduledSeen % cycle.length];
        scheduledSeen += 1;
      }

      let checkedInAt: Date | null = null;
      let startedAt: Date | null = null;
      let completedAt: Date | null = null;
      let cancelledAt: Date | null = null;
      let cancelledBy: ActorCtx | null = null;
      let cancelReason: string | null = null;
      let notes: string | null = null;
      let diagnosis: string | null = null;
      let followUpDate: string | null = null;

      if (e.status === "COMPLETED") {
        startedAt = addMinutes(slot.slotStart, randInt(2, 6));
        completedAt = addMinutes(startedAt, randInt(11, 19));
        checkedInAt = addMinutes(startedAt, -randInt(8, 20));
        notes = NOTES[e.noteIdx ?? 0];
        diagnosis = DIAGNOSES[e.noteIdx ?? 0];
        followUpDate = rand() < 0.4 ? addDays(today, randInt(7, 21)) : null;
      } else if (e.status === "IN_CONSULTATION") {
        startedAt = clampDate(addMinutes(now, -randInt(3, 10)), slot.slotStart, now);
        checkedInAt = addMinutes(startedAt, -randInt(9, 22));
      } else if (e.status === "CHECKED_IN") {
        checkedInAt = addMinutes(now, -randInt(4, 24));
      } else if (e.status === "NO_SHOW") {
        cancelledAt = addMinutes(slot.slotEnd, 12);
        cancelledBy = RECEPTION_BY_BRANCH[doctor.branchId];
        cancelReason = "Patient did not show up";
      } else if (e.status === "CANCELLED") {
        cancelledAt = addMinutes(now, -randInt(25, 90));
        cancelledBy = e.patient.id === "pat_rahim" ? ACTORS.patientRahim : RECEPTION_BY_BRANCH[doctor.branchId];
        cancelReason = pick(cancelReasons);
      }

      await createSeededAppointment({
        patient: e.patient, doctor, date: today, slot, tokenNumber: token,
        status: e.status, createdAt, bookedBy: RECEPTION_BY_BRANCH[doctor.branchId],
        paymentPlan: plan, checkedInAt, startedAt, completedAt, cancelledAt, cancelledBy, cancelReason,
        notes, diagnosis, followUpDate, notify: true,
      });

      // "It's your turn" for a portal patient who is currently in consultation.
      if (e.status === "IN_CONSULTATION" && e.patient.userId) {
        addNotif(e.patient.userId, "QUEUE_TURN", "It's your turn", `Token #${token} — please proceed to Dr. ${doctor.name}'s room now.`, "/portal", startedAt ?? now, null);
      }
    }

    // Fatema also visits today (scheduled, unpaid) — makes the receptionist's board richer.
    if (isDemoDoctor) {
      const free = slots.find((s) => !entries.some((e) => e.slot.slotStart.getTime() === s.slotStart.getTime()) && s.slotStart.getTime() > nowMs);
      if (free) {
        const token = total + 1;
        const createdAt = addMinutes(now, -randInt(20, 50));
        await createSeededAppointment({
          patient: fatema, doctor, date: today, slot: free, tokenNumber: token,
          status: "SCHEDULED", createdAt, bookedBy: ACTORS.receptionUttara,
          paymentPlan: "UNPAID", notify: true,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Upcoming days (next 6 days) + a schedule-change demo for Dr. Rezaul
// ---------------------------------------------------------------------------
async function seedFuture() {
  console.log("• Seeding upcoming appointments and a doctor schedule change…");
  const doctors = ALL_DOCTORS();
  const pool = PATIENT_POOL().filter((p) => p.id !== "pat_rahim" && p.id !== "pat_fatema");
  const rahim = PATIENT_BY_ID.pat_rahim;

  for (let offset = 1; offset <= 6; offset++) {
    const date = addDays(today, offset);
    for (let di = 0; di < doctors.length; di++) {
      const doctor = doctors[di];
      const slots = generateSlots(date, doctor.weekly, null);
      if (slots.length === 0) continue;
      const count = 3 + (di % 2);
      const chosen = spreadSlots(slots, count);
      const total = chosen.length;

      for (let k = 0; k < chosen.length; k++) {
        const slot = chosen[k];
        let patient = pick(pool);
        // Ensure Rahim has two upcoming appointments to play with (reschedule / cancel).
        if (doctor.profileId === "doc_tanvir" && offset === 2 && k === 0) patient = rahim;
        if (doctor.profileId === "doc_kamrul" && offset === 4 && k === 1) patient = rahim;

        const token = k + 1;
        // Booked over the last few days (never "today") so that today's
        // collections reflect today's visits rather than future bookings.
        const daysAgo = 1 + ((di + offset + k) % 4);
        const createdAt = new Date(nowMs - daysAgo * 24 * 60 * 60_000 - (total - token + 1) * 53 * 60_000 - 80 * 60_000 - di * 7 * 60_000);
        const cycle: PaymentPlan[] = ["PAID", "UNPAID", "PAID", "PARTIAL"];
        const plan = cycle[(k + offset + di) % cycle.length];

        await createSeededAppointment({
          patient, doctor, date, slot, tokenNumber: token,
          status: "SCHEDULED", createdAt, bookedBy: RECEPTION_BY_BRANCH[doctor.branchId],
          paymentPlan: plan, notify: true,
        });
      }
    }
  }

  // --- Schedule-change demo: Dr. Rezaul takes emergency leave on day +3.
  const leaveDate = addDays(today, 3);
  const rezaul = DOCTOR_BY_ID.doc_rezaul;
  const affected = await prisma.appointment.findMany({
    where: { doctorId: rezaul.profileId, appointmentDate: leaveDate, status: "SCHEDULED" },
    include: { patient: { select: { id: true, fullName: true, userId: true, phone: true } } },
    orderBy: { tokenNumber: "asc" },
  });
  const override = await prisma.scheduleOverride.create({
    data: {
      doctorId: rezaul.profileId,
      branchId: rezaul.branchId,
      date: leaveDate,
      type: "DAY_OFF",
      reason: "Emergency surgery — visiting consultant unavailable",
      createdById: rezaul.userId,
      createdAt: addMinutes(now, -18),
    },
  });
  const reasonLabel = "Doctor unavailable — Emergency surgery — visiting consultant unavailable";
  for (const appt of affected) {
    await prisma.appointment.update({
      where: { id: appt.id },
      data: { status: "NEEDS_RESCHEDULE", needsRescheduleReason: reasonLabel, version: { increment: 1 } },
    });
    addAudit({
      actor: rezaul.actor, entityType: "Appointment", entityId: appt.id, action: "SCHEDULE_CHANGED", at: addMinutes(now, -17),
      branchId: rezaul.branchId, reason: "Emergency surgery — visiting consultant unavailable",
      diff: { status: { from: "SCHEDULED", to: "NEEDS_RESCHEDULE" } },
      summary: `Appointment (token #${appt.tokenNumber}) marked "Needs reschedule": ${reasonLabel}`,
    });
    addNotif(
      appt.patient.userId, "SCHEDULE_CHANGED", "Your appointment needs a new time",
      `Dr. ${rezaul.name}'s schedule on ${formatDate(leaveDate, "weekday")} changed (Emergency surgery — visiting consultant unavailable). Your token #${appt.tokenNumber} at ${formatTime(appt.slotStart)} was released — please choose a new slot.`,
      "/portal/appointments", addMinutes(now, -17), null,
    );
  }
  addNotif(
    ACTORS.receptionBanani.id, "SCHEDULE_CHANGED", `${affected.length} appointment${affected.length === 1 ? "" : "s"} need rescheduling`,
    `Dr. ${rezaul.name} — ${formatDate(leaveDate, "weekday")}: ${reasonLabel}. Please contact the affected patients to rebook.`,
    `/appointments?date=${leaveDate}&status=NEEDS_RESCHEDULE`, addMinutes(now, -17), null,
  );
  addNotif(
    ACTORS.admin.id, "SCHEDULE_CHANGED", "Doctor schedule changed",
    `Dr. ${rezaul.name} — ${formatDate(leaveDate, "weekday")}: ${reasonLabel}. ${affected.length} appointment${affected.length === 1 ? "" : "s"} marked as needs reschedule.`,
    `/schedules?doctorId=${rezaul.profileId}`, addMinutes(now, -17), null,
  );
  addAudit({
    actor: rezaul.actor, entityType: "ScheduleOverride", entityId: override.id, action: "CREATE", at: addMinutes(now, -18),
    branchId: rezaul.branchId, reason: "Emergency surgery — visiting consultant unavailable",
    diff: { date: { from: null, to: leaveDate }, type: { from: null, to: "DAY_OFF" }, affectedAppointments: { from: null, to: affected.length } },
    summary: `Day off for Dr. ${rezaul.name} on ${formatDate(leaveDate, "weekday")}: Emergency surgery — visiting consultant unavailable. ${affected.length} appointment(s) released.`,
  });
}

// ---------------------------------------------------------------------------
// Laboratory orders across the workflow
// ---------------------------------------------------------------------------
interface LabSeedSpec {
  patient: PatientCtx;
  doctorId?: string | null;
  branchId: string;
  testIds: string[];
  createdBy: ActorCtx;
  status: LabOrderStatus;
  createdAt: Date;
  paid: boolean;
  paidAt?: Date;
  paymentMethod?: PaymentMethod;
  collectedAt?: Date;
  collectedBy?: ActorCtx;
  processingStartedAt?: Date;
  submittedAt?: Date;
  submittedBy?: ActorCtx;
  reviewedAt?: Date;
  reviewedBy?: ActorCtx;
  releasedAt?: Date;
  reviewNote?: string;
  results?: Record<string, { value: string; flag: ResultFlag; unit?: string; range?: string }>;
  notifyPatientRead?: boolean;
}

async function createSeededLabOrder(spec: LabSeedSpec) {
  const { patient, branchId, createdBy, createdAt } = spec;
  const tests = spec.testIds.map((id) => TEST_BY_ID[id]);
  const total = round2(tests.reduce((sum, t) => sum + t.price, 0));
  const reception = RECEPTION_BY_BRANCH[branchId];
  const branchName = BRANCH_NAME[branchId];

  const orderNumber = docNo("LAB", createdAt);
  const sampleBarcode = spec.collectedAt ? docNo("SMP", spec.collectedAt) : null;
  const reportCode = spec.releasedAt ? docNo("RPT", spec.releasedAt) : null;

  const order = await prisma.labOrder.create({
    data: {
      orderNumber,
      patientId: patient.id,
      branchId,
      doctorId: spec.doctorId ?? null,
      createdById: createdBy.id,
      status: spec.status,
      sampleBarcode,
      collectedAt: spec.collectedAt ?? null,
      collectedById: spec.collectedBy?.id ?? null,
      processingStartedAt: spec.processingStartedAt ?? null,
      submittedAt: spec.submittedAt ?? null,
      submittedById: spec.submittedBy?.id ?? null,
      reviewedAt: spec.reviewedAt ?? null,
      reviewedById: spec.reviewedBy?.id ?? null,
      releasedAt: spec.releasedAt ?? null,
      reviewNote: spec.reviewNote ?? null,
      reportCode,
      version: 1 + (spec.collectedAt ? 1 : 0) + (spec.processingStartedAt ? 1 : 0) + (spec.submittedAt ? 1 : 0) + (spec.releasedAt ? 1 : 0),
      createdAt,
      items: {
        create: tests.map((t) => {
          const res = spec.results?.[t.id];
          return {
            labTestId: t.id,
            testCode: t.code,
            testName: t.name,
            price: t.price,
            resultValue: res?.value ?? null,
            resultUnit: res?.unit ?? t.unit,
            referenceRange: res?.range ?? t.referenceRange,
            flag: res?.flag ?? null,
            enteredById: res && spec.submittedBy ? spec.submittedBy.id : null,
            enteredAt: res ? (spec.submittedAt ?? createdAt) : null,
          };
        }),
      },
    },
  });

  const invoiceNumber = docNo("INV", createdAt);
  const paidAmount = spec.paid ? total : 0;
  const invoice = await prisma.invoice.create({
    data: {
      invoiceNumber,
      patientId: patient.id,
      branchId,
      labOrderId: order.id,
      status: computeInvoiceStatus({ total, paidAmount, cancelled: false }),
      subtotal: total,
      discountAmount: 0,
      total,
      paidAmount,
      createdById: createdBy.id,
      createdAt,
      items: {
        create: tests.map((t) => ({
          description: `Lab test — ${t.name} (${t.code})`,
          sourceType: "LAB_TEST",
          quantity: 1,
          unitPrice: t.price,
          lineTotal: t.price,
        })),
      },
    },
  });

  let paidAt: Date | null = null;
  let method: PaymentMethod | null = null;
  if (spec.paid) {
    paidAt = spec.paidAt ?? addMinutes(createdAt, 8);
    method = spec.paymentMethod ?? pickMethod();
    await prisma.payment.create({
      data: {
        receiptNumber: docNo("RCP", paidAt),
        invoiceId: invoice.id,
        amount: total,
        method,
        reference: method === "CASH" ? null : `${method}-${randInt(100000, 999999)}`,
        receivedById: reception.id,
        paidAt,
      },
    });
  }

  const testLabel = tests.map((t) => t.name).join(", ");
  const oldEnough = (d: Date) => d.getTime() < dhakaInstant(today, "00:00").getTime();
  const readFor = (d: Date) => (spec.notifyPatientRead === false ? null : oldEnough(d) ? addMinutes(d, 150) : null);

  // Audit trail
  addAudit({
    actor: createdBy, entityType: "LabOrder", entityId: order.id, action: "CREATE", at: createdAt, branchId,
    summary: `Created lab order ${orderNumber} for ${patient.fullName} (${patient.mrn}) — ${testLabel} — ${formatMoney(total)}`,
    diff: { status: { from: null, to: "ORDERED" }, tests: { from: null, to: testLabel }, total: { from: null, to: total } },
  });
  if (paidAt && method) {
    addAudit({
      actor: reception, entityType: "Invoice", entityId: invoice.id, action: "PAYMENT_RECORDED", at: paidAt, branchId,
      summary: `Recorded payment ${formatMoney(total, { exact: true })} via ${method} for ${invoiceNumber} (docNo) — ${patient.fullName}`.replace(" (docNo)", ""),
      diff: { paidAmount: { from: 0, to: total }, status: { from: "UNPAID", to: "PAID" } },
    });
  }
  if (spec.collectedAt && spec.collectedBy) {
    addAudit({
      actor: spec.collectedBy, entityType: "LabOrder", entityId: order.id, action: "COLLECT_SAMPLE", at: spec.collectedAt, branchId,
      summary: `Collected sample for ${orderNumber} — ${patient.fullName} (barcode ${sampleBarcode})`,
      diff: { status: { from: "ORDERED", to: "SAMPLE_COLLECTED" } },
    });
  }
  if (spec.processingStartedAt && spec.collectedBy) {
    addAudit({
      actor: spec.collectedBy, entityType: "LabOrder", entityId: order.id, action: "START_PROCESSING", at: spec.processingStartedAt, branchId,
      summary: `Started processing ${orderNumber} — ${testLabel}`,
      diff: { status: { from: "SAMPLE_COLLECTED", to: "IN_PROGRESS" } },
    });
  }
  if (spec.submittedAt && spec.submittedBy) {
    addAudit({
      actor: spec.submittedBy, entityType: "LabOrder", entityId: order.id, action: "SUBMIT_RESULTS", at: spec.submittedAt, branchId,
      summary: `Submitted results for ${orderNumber} (${patient.fullName}) for pathologist verification`,
      diff: { status: { from: "IN_PROGRESS", to: "AWAITING_REVIEW" } },
    });
  }
  if (spec.releasedAt && spec.reviewedBy) {
    addAudit({
      actor: spec.reviewedBy, entityType: "LabOrder", entityId: order.id, action: "RELEASE", at: spec.releasedAt, branchId,
      summary: `Verified and released report ${reportCode} for ${orderNumber} (${patient.fullName})${spec.reviewNote ? ` — note: ${spec.reviewNote}` : ""}`,
      diff: { status: { from: "AWAITING_REVIEW", to: "RELEASED" }, reportCode: { from: null, to: reportCode } },
    });
  }

  // Notifications
  if (spec.paid && paidAt && method) {
    addNotif(
      patient.userId, "PAYMENT_RECEIVED", "Payment received",
      `We received ${formatMoney(total, { exact: true })} (${method}) for invoice ${invoiceNumber}. The invoice is now fully paid.`,
      "/portal/invoices", paidAt, readFor(paidAt),
    );
  }
  addNotif(
    patient.userId, "LAB_UPDATE", "Lab tests ordered",
    `${tests.length} test${tests.length === 1 ? "" : "s"} ordered at ${branchName} (${orderNumber}): ${testLabel}. ${spec.paid ? "Payment received — please visit the sample collection desk." : `Please pay ${formatMoney(total)} at reception, then visit the sample collection desk.`}`,
    "/portal/invoices", addMinutes(createdAt, 2), readFor(addMinutes(createdAt, 2)),
  );
  if (spec.paid && spec.status === "ORDERED") {
    const labs = await prisma.user.findMany({ where: { role: "LAB_TECHNICIAN", branchId, isActive: true }, select: { id: true } });
    for (const lab of labs) {
      addNotif(lab.id, "LAB_UPDATE", "Sample collection ready", `Order ${orderNumber} for ${patient.fullName} (${testLabel}) is fully paid and ready for sample collection.`, `/lab/${order.id}`, paidAt ?? createdAt, null);
    }
  }
  if (spec.collectedAt) {
    addNotif(
      patient.userId, "LAB_UPDATE", "Sample collected",
      `Your sample for order ${orderNumber} (${testLabel}) was collected at ${branchName}. Sample barcode: ${sampleBarcode}. We will notify you as soon as the report is released.`,
      "/portal/reports", spec.collectedAt, readFor(spec.collectedAt),
    );
  }
  if (spec.status === "AWAITING_REVIEW" && spec.submittedAt) {
    const paths = await prisma.user.findMany({ where: { role: "PATHOLOGIST", branchId, isActive: true }, select: { id: true } });
    for (const path of paths) {
      addNotif(path.id, "LAB_UPDATE", "Report awaiting verification", `Order ${orderNumber} for ${patient.fullName} (${testLabel}) was submitted by ${spec.submittedBy?.fullName ?? "the lab"} and needs pathologist review.`, `/lab/${order.id}`, spec.submittedAt, null);
    }
  }
  if (spec.releasedAt) {
    addNotif(
      patient.userId, "REPORT_RELEASED", "Your lab report is ready",
      `Report ${reportCode} for order ${orderNumber} (${testLabel}) has been verified by our pathologist and is now available in your portal.`,
      `/portal/reports/${order.id}`, spec.releasedAt, readFor(spec.releasedAt),
    );
    if (spec.doctorId) {
      const doc = DOCTOR_BY_ID[spec.doctorId];
      addNotif(doc.userId, "LAB_UPDATE", "Lab report released", `${patient.fullName}'s report ${reportCode} (${orderNumber}) was verified and released by ${spec.reviewedBy?.fullName}.`, `/lab/${order.id}`, spec.releasedAt, readFor(spec.releasedAt));
    }
  }

  return { id: order.id, orderNumber, invoiceId: invoice.id };
}

async function seedLabOrders() {
  console.log("• Seeding laboratory orders across every workflow stage…");
  const rahim = PATIENT_BY_ID.pat_rahim;
  const fatema = PATIENT_BY_ID.pat_fatema;
  const arif = DOCTOR_BY_ID.doc_arif;
  const labUttara = ACTORS.labUttara;
  const pathUttara = ACTORS.pathUttara;

  const safePast = (candidate: Date) => clampDate(candidate, addMinutes(now, -60 * 24 * 3), addMinutes(now, -4));

  // 1) RELEASED report for Rahim (yesterday) — unread notification, visible in portal.
  const y1 = addDays(today, -1);
  const rel1Created = dhakaInstant(y1, "09:05");
  await createSeededLabOrder({
    patient: rahim, doctorId: arif.profileId, branchId: "br_uttara",
    testIds: ["test_cbc", "test_lipid", "test_alt"], createdBy: arif.actor,
    status: "RELEASED", createdAt: rel1Created, paid: true, paidAt: dhakaInstant(y1, "09:20"), paymentMethod: "CASH",
    collectedAt: dhakaInstant(y1, "09:45"), collectedBy: labUttara,
    processingStartedAt: dhakaInstant(y1, "10:10"),
    submittedAt: dhakaInstant(y1, "11:15"), submittedBy: labUttara,
    reviewedAt: dhakaInstant(y1, "12:05"), reviewedBy: pathUttara, releasedAt: dhakaInstant(y1, "12:05"),
    reviewNote: "Borderline total cholesterol — advise lifestyle modification and repeat lipid profile in 3 months.",
    results: {
      test_cbc: { value: "7.2", flag: "NORMAL" },
      test_lipid: { value: "215", flag: "HIGH" },
      test_alt: { value: "34", flag: "NORMAL" },
    },
    notifyPatientRead: false,
  });

  // 2) Older RELEASED report for Rahim (4 days ago) — already read.
  const y4 = addDays(today, -4);
  const rel2Created = dhakaInstant(y4, "10:15");
  await createSeededLabOrder({
    patient: rahim, doctorId: arif.profileId, branchId: "br_uttara",
    testIds: ["test_hba1c", "test_crea"], createdBy: arif.actor,
    status: "RELEASED", createdAt: rel2Created, paid: true, paidAt: dhakaInstant(y4, "10:30"), paymentMethod: "BKASH",
    collectedAt: dhakaInstant(y4, "10:50"), collectedBy: labUttara,
    processingStartedAt: dhakaInstant(y4, "11:05"),
    submittedAt: dhakaInstant(y4, "13:40"), submittedBy: labUttara,
    reviewedAt: dhakaInstant(y4, "15:20"), reviewedBy: pathUttara, releasedAt: dhakaInstant(y4, "15:20"),
    results: {
      test_hba1c: { value: "5.8", flag: "HIGH" },
      test_crea: { value: "0.9", flag: "NORMAL" },
    },
  });

  // 3) RELEASED report at Dhanmondi (3 days ago) for Selina.
  const y3 = addDays(today, -3);
  const rel3Created = dhakaInstant(y3, "11:30");
  await createSeededLabOrder({
    patient: PATIENT_BY_ID.pat_selina, doctorId: "doc_tanvir", branchId: "br_dhanmondi",
    testIds: ["test_tsh", "test_fbs"], createdBy: ACTORS.receptionDhanmondi,
    status: "RELEASED", createdAt: rel3Created, paid: true, paidAt: dhakaInstant(y3, "11:40"), paymentMethod: "BKASH",
    collectedAt: dhakaInstant(y3, "12:00"), collectedBy: ACTORS.labDhanmondi,
    processingStartedAt: dhakaInstant(y3, "12:20"),
    submittedAt: dhakaInstant(y3, "16:10"), submittedBy: ACTORS.labDhanmondi,
    reviewedAt: dhakaInstant(y3, "17:45"), reviewedBy: ACTORS.pathDhanmondi, releasedAt: dhakaInstant(y3, "17:45"),
    reviewNote: "TSH mildly elevated — repeat with free T4 after 6 weeks.",
    results: {
      test_tsh: { value: "6.8", flag: "HIGH" },
      test_fbs: { value: "5.4", flag: "NORMAL" },
    },
  });

  // 4) AWAITING_REVIEW for Fatema — the pathologist can verify & release right away.
  const reviewCreated = safePast(addMinutes(now, -115));
  await createSeededLabOrder({
    patient: fatema, doctorId: arif.profileId, branchId: "br_uttara",
    testIds: ["test_cbc", "test_fbs"], createdBy: arif.actor,
    status: "AWAITING_REVIEW", createdAt: reviewCreated, paid: true, paidAt: addMinutes(reviewCreated, 9), paymentMethod: "BKASH",
    collectedAt: addMinutes(reviewCreated, 25), collectedBy: labUttara,
    processingStartedAt: addMinutes(reviewCreated, 42),
    submittedAt: addMinutes(now, -24), submittedBy: labUttara,
    results: {
      test_cbc: { value: "6.8", flag: "NORMAL" },
      test_fbs: { value: "7.1", flag: "HIGH" },
    },
  });

  // 5) ORDERED + PAID for Rahim — lab technician can collect the sample now.
  const orderedPaidCreated = safePast(addMinutes(now, -38));
  await createSeededLabOrder({
    patient: rahim, doctorId: arif.profileId, branchId: "br_uttara",
    testIds: ["test_lipid", "test_alt"], createdBy: arif.actor,
    status: "ORDERED", createdAt: orderedPaidCreated, paid: true, paidAt: addMinutes(orderedPaidCreated, 6), paymentMethod: "CASH",
    notifyPatientRead: false,
  });

  // 6) ORDERED + UNPAID for Tanjila — sample collection is blocked until payment.
  const orderedUnpaidCreated = safePast(addMinutes(now, -52));
  await createSeededLabOrder({
    patient: PATIENT_BY_ID.pat_tanjila, doctorId: null, branchId: "br_uttara",
    testIds: ["test_tsh"], createdBy: ACTORS.receptionUttara,
    status: "ORDERED", createdAt: orderedUnpaidCreated, paid: false,
  });

  // 7) SAMPLE_COLLECTED for Shahin (Uttara).
  const collectedCreated = safePast(addMinutes(now, -180));
  await createSeededLabOrder({
    patient: PATIENT_BY_ID.pat_shahin, doctorId: arif.profileId, branchId: "br_uttara",
    testIds: ["test_cbc", "test_crp"], createdBy: arif.actor,
    status: "SAMPLE_COLLECTED", createdAt: collectedCreated, paid: true, paidAt: addMinutes(collectedCreated, 10), paymentMethod: "CARD",
    collectedAt: addMinutes(now, -42), collectedBy: labUttara,
  });

  // 8) IN_PROGRESS for Karim (Dhanmondi).
  const inProgressCreated = safePast(addMinutes(now, -240));
  await createSeededLabOrder({
    patient: PATIENT_BY_ID.pat_karim, doctorId: "doc_tanvir", branchId: "br_dhanmondi",
    testIds: ["test_hba1c", "test_rbs"], createdBy: DOCTOR_BY_ID.doc_tanvir.actor,
    status: "IN_PROGRESS", createdAt: inProgressCreated, paid: true, paidAt: addMinutes(inProgressCreated, 12), paymentMethod: "BKASH",
    collectedAt: addMinutes(now, -170), collectedBy: ACTORS.labDhanmondi,
    processingStartedAt: addMinutes(now, -140),
  });
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const startedAt = Date.now();
  console.log(`\nMediFlow seed — clinic date ${formatDate(today, "long")} (Asia/Dhaka)\n`);
  await resetDatabase();
  await seedCore();
  await seedHistory();
  await seedToday();
  await seedFuture();
  await seedLabOrders();

  console.log(`• Writing ${auditRows.length} audit entries and ${notifRows.length} notifications…`);
  await prisma.auditLog.createMany({ data: auditRows });
  await prisma.notification.createMany({ data: notifRows });

  const [appointments, invoices, labOrders, payments] = await Promise.all([
    prisma.appointment.count(),
    prisma.invoice.count(),
    prisma.labOrder.count(),
    prisma.payment.count(),
  ]);

  console.log("\nSeed complete:");
  console.log(`  ${appointments} appointments · ${invoices} invoices · ${payments} payments · ${labOrders} lab orders`);
  console.log(`  ${auditRows.length} audit entries · ${notifRows.length} notifications`);
  console.log(`\nDemo accounts — password: ${DEMO_PASSWORD}`);
  console.log("  admin@mediflow.test             Administrator");
  console.log("  reception.uttara@mediflow.test  Receptionist (Uttara)");
  console.log("  doctor.medicine@mediflow.test   Doctor (Medicine, Uttara)");
  console.log("  lab.uttara@mediflow.test        Lab Technician (Uttara)");
  console.log("  path.uttara@mediflow.test       Pathologist (Uttara)");
  console.log("  patient@mediflow.test           Patient (Rahim Uddin)");
  console.log("  Other branches: reception.dhanmondi@, reception.banani@, doctor.cardio@, doctor.pedia@, doctor.gynae@, doctor.gp@, doctor.ent@, lab.dhanmondi@, path.dhanmondi@, patient.fatema@ (all @mediflow.test)");
  console.log(`\nDone in ${((Date.now() - startedAt) / 1000).toFixed(1)}s.\n`);
}

main()
  .catch((error) => {
    console.error("\nSeed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
