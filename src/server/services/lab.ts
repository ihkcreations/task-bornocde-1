import type { Prisma } from "@prisma/client";
import { prisma, runTransaction } from "../db";
import { AppError } from "../errors";
import { acquireLock } from "../locks";
import { nextInvoiceNumber, nextLabOrderNumber, nextReportCode, nextSampleBarcode } from "../numbering";
import { buildDiff, recordAudit } from "../audit";
import { assertBranchAccess, assertRole } from "../access";
import { notifyRole, notifyUsers } from "./notifications";
import { round2, serializeInvoiceSummary, toNum } from "./serializers";
import { planLabTransition, type LabAction } from "../domain/lab";
import { computeInvoiceStatus } from "../domain/billing";
import { formatMoney, todayDhaka } from "@/lib/format";
import type { InvoiceStatus, LabOrderStatus, ResultFlag } from "@/lib/constants";
import type { Actor } from "../types";
import type { z } from "zod";
import type { createLabTestSchema, updateLabTestSchema } from "@/lib/schemas";

type CreateLabOrderInput = { patientId: string; labTestIds: string[]; appointmentId?: string | null; branchId?: string | null; notes?: string | null };
type LabTransitionInput = {
  action: LabAction;
  version: number;
  results?: { itemId: string; resultValue: string; resultUnit?: string | null; referenceRange?: string | null; flag?: ResultFlag | null }[];
  reviewNote?: string | null;
  rejectionReason?: string | null;
  reason?: string | null;
};
type CreateLabTestInput = z.infer<typeof createLabTestSchema>;
type UpdateLabTestInput = z.infer<typeof updateLabTestSchema>;

// ---------------------------------------------------------------------------
// Test catalogue
// ---------------------------------------------------------------------------

function serializeLabTest(t: {
  id: string;
  code: string;
  name: string;
  category: string;
  sampleType: string;
  price: unknown;
  turnaroundHours: number;
  unit: string | null;
  referenceRange: string | null;
  isActive: boolean;
}) {
  return {
    id: t.id,
    code: t.code,
    name: t.name,
    category: t.category,
    sampleType: t.sampleType,
    price: toNum(t.price),
    turnaroundHours: t.turnaroundHours,
    unit: t.unit,
    referenceRange: t.referenceRange,
    isActive: t.isActive,
  };
}

export async function listLabTests(opts: { includeInactive?: boolean } = {}) {
  const tests = await prisma.labTest.findMany({
    where: opts.includeInactive ? {} : { isActive: true },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  return tests.map(serializeLabTest);
}

export async function createLabTest(actor: Actor, input: CreateLabTestInput) {
  assertRole(actor.role, ["ADMIN"]);
  return runTransaction(async (tx) => {
    const existing = await tx.labTest.findUnique({ where: { code: input.code } });
    if (existing) throw AppError.conflict(`A test with code ${input.code} already exists.`, "TEST_CODE_TAKEN");
    const test = await tx.labTest.create({
      data: {
        code: input.code,
        name: input.name,
        category: input.category,
        sampleType: input.sampleType,
        price: input.price,
        turnaroundHours: input.turnaroundHours,
        unit: input.unit,
        referenceRange: input.referenceRange,
      },
    });
    await recordAudit(tx, {
      actor,
      entityType: "LabTest",
      entityId: test.id,
      action: "CREATE",
      summary: `Added lab test ${test.name} (${test.code}) — ${formatMoney(input.price)}`,
      ipAddress: actor.ip,
    });
    return serializeLabTest(test);
  });
}

export async function updateLabTest(actor: Actor, id: string, input: UpdateLabTestInput) {
  assertRole(actor.role, ["ADMIN"]);
  return runTransaction(async (tx) => {
    const existing = await tx.labTest.findUnique({ where: { id } });
    if (!existing) throw AppError.notFound("lab test");

    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value === undefined) continue;
      const current = (existing as Record<string, unknown>)[key];
      if (key === "price") {
        if (toNum(current) !== value) changes[key] = value;
      } else if (current !== value) {
        changes[key] = value;
      }
    }
    if (Object.keys(changes).length === 0) return serializeLabTest(existing);

    const updated = await tx.labTest.update({ where: { id }, data: changes });
    const diff = buildDiff(existing as unknown as Record<string, unknown>, changes);
    await recordAudit(tx, {
      actor,
      entityType: "LabTest",
      entityId: id,
      action: "UPDATE",
      summary: `Updated lab test ${updated.name} (${updated.code}): ${Object.keys(diff).join(", ")}`,
      diff,
      ipAddress: actor.ip,
    });
    return serializeLabTest(updated);
  });
}

// ---------------------------------------------------------------------------
// Orders: list & detail
// ---------------------------------------------------------------------------

const labListInclude = {
  patient: { select: { id: true, mrn: true, fullName: true, phone: true } },
  doctor: { select: { id: true, user: { select: { fullName: true } } } },
  branch: { select: { id: true, name: true, code: true } },
  invoice: { select: { id: true, invoiceNumber: true, status: true, total: true, paidAmount: true } },
  items: { select: { id: true, testName: true, testCode: true, flag: true } },
} satisfies Prisma.LabOrderInclude;

type LabListRow = Prisma.LabOrderGetPayload<{ include: typeof labListInclude }>;

function serializeLabListRow(o: LabListRow) {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status as LabOrderStatus,
    createdAt: o.createdAt,
    releasedAt: o.releasedAt,
    sampleBarcode: o.sampleBarcode,
    reportCode: o.reportCode,
    rejectionReason: o.rejectionReason,
    patient: o.patient,
    doctorName: o.doctor ? o.doctor.user.fullName : null,
    branch: o.branch,
    invoice: o.invoice ? serializeInvoiceSummary(o.invoice) : null,
    tests: o.items.map((i) => i.testName),
    abnormalCount: o.items.filter((i) => i.flag && i.flag !== "NORMAL").length,
  };
}

export interface LabOrderListParams {
  statuses?: LabOrderStatus[] | null;
  branchId?: string | null;
  q?: string | null;
  limit?: number;
}

export async function listLabOrders(actor: Actor, params: LabOrderListParams = {}) {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST", "PATIENT"]);
  const where: Prisma.LabOrderWhereInput = {};

  if (actor.role === "PATIENT") {
    if (!actor.patientId) throw AppError.forbidden("Your account is not linked to a patient record.");
    where.patientId = actor.patientId;
    // Patients only ever see released reports, regardless of requested filters.
    where.status = "RELEASED";
  } else {
    if (actor.role === "DOCTOR") {
      if (!actor.doctorId) throw AppError.forbidden("Your account is not linked to a doctor profile.");
      where.doctorId = actor.doctorId;
    } else if (actor.role === "ADMIN") {
      if (params.branchId) where.branchId = params.branchId;
    } else {
      where.branchId = actor.branchId ?? "__none__";
    }
    if (params.statuses && params.statuses.length > 0) where.status = { in: params.statuses };
  }

  const q = params.q?.trim();
  if (q) {
    where.OR = [
      { orderNumber: { contains: q, mode: "insensitive" } },
      { sampleBarcode: { contains: q, mode: "insensitive" } },
      { reportCode: { contains: q, mode: "insensitive" } },
      { patient: { fullName: { contains: q, mode: "insensitive" } } },
      { patient: { phone: { contains: q } } },
      { patient: { mrn: { contains: q, mode: "insensitive" } } },
    ];
  }

  const limit = Math.min(300, Math.max(1, params.limit ?? 120));
  const rows = await prisma.labOrder.findMany({
    where,
    include: labListInclude,
    orderBy: [{ createdAt: "desc" }],
    take: limit,
  });
  return { items: rows.map(serializeLabListRow) };
}

const labDetailInclude = {
  patient: {
    select: {
      id: true,
      mrn: true,
      fullName: true,
      phone: true,
      email: true,
      gender: true,
      dateOfBirth: true,
      bloodGroup: true,
      allergies: true,
      userId: true,
    },
  },
  doctor: { include: { user: { select: { fullName: true, email: true } } } },
  branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
  appointment: { select: { id: true, appointmentDate: true, tokenNumber: true } },
  createdBy: { select: { fullName: true, role: true } },
  collectedBy: { select: { fullName: true } },
  submittedBy: { select: { fullName: true } },
  reviewedBy: { select: { fullName: true } },
  items: { orderBy: { testName: "asc" }, include: { enteredBy: { select: { fullName: true } } } },
  invoice: {
    include: {
      items: true,
      payments: { orderBy: { paidAt: "desc" }, include: { receivedBy: { select: { fullName: true } } } },
      refunds: { orderBy: { refundedAt: "desc" }, include: { refundedBy: { select: { fullName: true } } } },
    },
  },
} satisfies Prisma.LabOrderInclude;

type LabDetailRow = Prisma.LabOrderGetPayload<{ include: typeof labDetailInclude }>;

function serializeLabDetail(o: LabDetailRow) {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status as LabOrderStatus,
    notes: o.notes,
    sampleBarcode: o.sampleBarcode,
    reportCode: o.reportCode,
    rejectionReason: o.rejectionReason,
    reviewNote: o.reviewNote,
    submittedById: o.submittedById,
    version: o.version,
    createdAt: o.createdAt,
    collectedAt: o.collectedAt,
    processingStartedAt: o.processingStartedAt,
    submittedAt: o.submittedAt,
    reviewedAt: o.reviewedAt,
    releasedAt: o.releasedAt,
    patient: { ...o.patient, userId: undefined },
    doctor: o.doctor
      ? { id: o.doctor.id, fullName: o.doctor.user.fullName, email: o.doctor.user.email, specialization: o.doctor.specialization }
      : null,
    branch: o.branch,
    appointment: o.appointment,
    people: {
      createdBy: o.createdBy.fullName,
      collectedBy: o.collectedBy?.fullName ?? null,
      submittedBy: o.submittedBy?.fullName ?? null,
      reviewedBy: o.reviewedBy?.fullName ?? null,
    },
    items: o.items.map((i) => ({
      id: i.id,
      testCode: i.testCode,
      testName: i.testName,
      price: toNum(i.price),
      resultValue: i.resultValue,
      resultUnit: i.resultUnit,
      referenceRange: i.referenceRange,
      flag: i.flag,
      enteredBy: i.enteredBy?.fullName ?? null,
      enteredAt: i.enteredAt,
    })),
    invoice: o.invoice
      ? {
          ...serializeInvoiceSummary(o.invoice),
          subtotal: toNum(o.invoice.subtotal),
          discountAmount: toNum(o.invoice.discountAmount),
          discountReason: o.invoice.discountReason,
          refundedAmount: toNum(o.invoice.refundedAmount),
          cancellationReason: o.invoice.cancellationReason,
          createdAt: o.invoice.createdAt,
          items: o.invoice.items.map((i) => ({
            id: i.id,
            description: i.description,
            sourceType: i.sourceType,
            quantity: i.quantity,
            unitPrice: toNum(i.unitPrice),
            lineTotal: toNum(i.lineTotal),
          })),
          payments: o.invoice.payments.map((p) => ({
            id: p.id,
            receiptNumber: p.receiptNumber,
            amount: toNum(p.amount),
            method: p.method,
            reference: p.reference,
            note: p.note,
            paidAt: p.paidAt,
            receivedBy: p.receivedBy.fullName,
          })),
          refunds: o.invoice.refunds.map((r) => ({
            id: r.id,
            refundNumber: r.refundNumber,
            amount: toNum(r.amount),
            reason: r.reason,
            method: r.method,
            refundedAt: r.refundedAt,
            refundedBy: r.refundedBy.fullName,
          })),
        }
      : null,
  };
}

export type LabOrderDetail = ReturnType<typeof serializeLabDetail>;

function authorizeView(
  actor: Actor,
  order: { patientId: string; branchId: string; doctorId: string | null; status: string },
): void {
  if (actor.role === "PATIENT") {
    if (actor.patientId !== order.patientId || order.status !== "RELEASED") {
      // Hide existence of other patients' orders and unreleased reports.
      throw AppError.notFound("report");
    }
    return;
  }
  if (actor.role === "ADMIN") return;
  if (actor.role === "DOCTOR") {
    if (actor.doctorId !== order.doctorId) {
      throw AppError.forbidden("Doctors can only view lab orders they referred.");
    }
    return;
  }
  assertBranchAccess(actor, order.branchId);
}

export async function getLabOrder(actor: Actor, id: string): Promise<LabOrderDetail> {
  const order = await prisma.labOrder.findUnique({ where: { id }, include: labDetailInclude });
  if (!order) throw AppError.notFound("lab order");
  authorizeView(actor, order);
  return serializeLabDetail(order);
}

// ---------------------------------------------------------------------------
// Create order (+ invoice)
// ---------------------------------------------------------------------------

export async function createLabOrder(actor: Actor, input: CreateLabOrderInput) {
  assertRole(actor.role, ["DOCTOR", "RECEPTIONIST", "ADMIN"]);
  const testIds = [...new Set(input.labTestIds)];
  if (testIds.length === 0) throw AppError.unprocessable("Select at least one test.", "TESTS_REQUIRED");

  const orderId = await runTransaction(async (tx) => {
    const today = todayDhaka();
    const patient = await tx.patient.findUnique({
      where: { id: input.patientId },
      include: { user: { select: { id: true } }, registrationBranch: { select: { id: true, name: true } } },
    });
    if (!patient) throw AppError.notFound("patient");

    const tests = await tx.labTest.findMany({ where: { id: { in: testIds }, isActive: true } });
    if (tests.length !== testIds.length) {
      throw AppError.unprocessable("One or more selected tests are unavailable. Refresh the test list and try again.", "TEST_UNAVAILABLE");
    }
    // Keep a stable, catalogue-ordered list.
    tests.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

    let appointmentId: string | null = null;
    let branchId: string;
    let doctorId: string | null = null;

    if (input.appointmentId) {
      const appointment = await tx.appointment.findUnique({
        where: { id: input.appointmentId },
        include: { doctor: { include: { user: { select: { fullName: true } } } }, branch: { select: { id: true, name: true } } },
      });
      if (!appointment) throw AppError.notFound("appointment");
      if (appointment.patientId !== patient.id) {
        throw AppError.unprocessable("The selected appointment belongs to a different patient.", "APPOINTMENT_MISMATCH");
      }
      if (actor.role === "DOCTOR" && appointment.doctorId !== actor.doctorId) {
        throw AppError.forbidden("You can only order tests for your own patients.");
      }
      if (!["CHECKED_IN", "IN_CONSULTATION", "COMPLETED"].includes(appointment.status)) {
        throw AppError.conflict("Lab tests can be ordered once the patient is checked in for the consultation.", "APPOINTMENT_NOT_ACTIVE");
      }
      appointmentId = appointment.id;
      branchId = appointment.branchId;
      doctorId = appointment.doctorId;
    } else if (actor.role === "DOCTOR") {
      if (!actor.doctorId) throw AppError.forbidden("Your account is not linked to a doctor profile.");
      if (!actor.branchId) throw AppError.unprocessable("Your account is not assigned to a branch.");
      doctorId = actor.doctorId;
      branchId = actor.branchId;
    } else if (actor.role === "RECEPTIONIST") {
      if (!actor.branchId) throw AppError.forbidden();
      branchId = actor.branchId;
    } else {
      branchId = input.branchId ?? actor.branchId ?? patient.registrationBranchId;
    }

    const branch = await tx.branch.findUnique({ where: { id: branchId } });
    if (!branch || !branch.isActive) throw AppError.unprocessable("The selected branch is not active.", "INVALID_BRANCH");
    if (actor.role !== "ADMIN" && actor.role !== "DOCTOR") assertBranchAccess(actor, branchId);

    const procedureNames = tests.map((t) => t.name).join(", ");
    const orderNumber = await nextLabOrderNumber(tx, today);
    const subtotal = round2(tests.reduce((sum, t) => sum + toNum(t.price), 0));

    const order = await tx.labOrder.create({
      data: {
        orderNumber,
        patientId: patient.id,
        branchId,
        doctorId,
        appointmentId,
        createdById: actor.id,
        notes: input.notes,
        items: {
          create: tests.map((t) => ({
            labTestId: t.id,
            testCode: t.code,
            testName: t.name,
            price: t.price,
            resultUnit: t.unit,
            referenceRange: t.referenceRange,
          })),
        },
      },
    });

    const invoiceNumber = await nextInvoiceNumber(tx, today);
    const invoiceStatus = computeInvoiceStatus({ total: subtotal, paidAmount: 0, cancelled: false });
    await tx.invoice.create({
      data: {
        invoiceNumber,
        patientId: patient.id,
        branchId,
        labOrderId: order.id,
        status: invoiceStatus,
        subtotal,
        discountAmount: 0,
        total: subtotal,
        paidAmount: 0,
        createdById: actor.id,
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

    if (invoiceStatus === "PAID") {
      await notifyRole(tx, "LAB_TECHNICIAN", branchId, {
        type: "LAB_UPDATE",
        title: "Sample collection ready",
        body: `Order ${orderNumber} for ${patient.fullName} (${procedureNames}) is fully paid and ready for sample collection.`,
        link: `/lab/${order.id}`,
      });
    }
    await notifyUsers(tx, [patient.user?.id], {
      type: "LAB_UPDATE",
      title: "Lab tests ordered",
      body: `${tests.length} test${tests.length === 1 ? "" : "s"} ordered at ${branch.name} (${orderNumber}): ${procedureNames}. Please pay ${formatMoney(subtotal)} at reception, then visit the sample collection desk.`,
      link: "/portal/invoices",
    });

    await recordAudit(tx, {
      actor,
      entityType: "LabOrder",
      entityId: order.id,
      action: "CREATE",
      summary: `Created lab order ${orderNumber} for ${patient.fullName} (${patient.mrn}) — ${procedureNames} — ${formatMoney(subtotal)}`,
      branchId,
      diff: {
        status: { from: null, to: "ORDERED" },
        tests: { from: null, to: procedureNames },
        total: { from: null, to: subtotal },
      },
      ipAddress: actor.ip,
    });

    return order.id;
  });

  return getLabOrder(actor, orderId);
}

// ---------------------------------------------------------------------------
// Workflow transitions
// ---------------------------------------------------------------------------

export async function transitionLabOrder(actor: Actor, id: string, input: LabTransitionInput) {
  assertRole(actor.role, ["LAB_TECHNICIAN", "PATHOLOGIST", "RECEPTIONIST", "ADMIN"]);

  await runTransaction(async (tx) => {
    await acquireLock(tx, `lab:${id}`);

    const order = await tx.labOrder.findUnique({
      where: { id },
      include: {
        items: { orderBy: { testName: "asc" } },
        invoice: true,
        patient: { select: { id: true, userId: true, fullName: true, mrn: true } },
        doctor: { include: { user: { select: { id: true, fullName: true } } } },
        branch: { select: { id: true, name: true } },
      },
    });
    if (!order) throw AppError.notFound("lab order");

    if (actor.role !== "ADMIN") assertBranchAccess(actor, order.branchId);

    const invoiceState = order.invoice
      ? {
          invoiceNumber: order.invoice.invoiceNumber,
          status: order.invoice.status as InvoiceStatus,
          balanceDue: round2(Math.max(0, toNum(order.invoice.total) - toNum(order.invoice.paidAmount))),
          paidAmount: toNum(order.invoice.paidAmount),
        }
      : null;

    const action = input.action as LabAction;
    const now = new Date();
    const plan = planLabTransition({
      action,
      order: {
        id: order.id,
        status: order.status as LabOrderStatus,
        version: order.version,
        submittedById: order.submittedById,
        invoice: invoiceState,
        items: order.items.map((i) => ({ id: i.id, testName: i.testName, resultValue: i.resultValue })),
      },
      actor: { id: actor.id, role: actor.role },
      input: {
        version: input.version,
        results: input.results,
        reviewNote: input.reviewNote,
        rejectionReason: input.rejectionReason,
        reason: input.reason,
      },
      now,
    });

    const today = todayDhaka();
    const data: Record<string, unknown> = { ...plan.patch };
    const diff: Record<string, { from: unknown; to: unknown }> = {
      status: { from: order.status, to: plan.nextStatus },
    };

    if (action === "COLLECT_SAMPLE") {
      const barcode = await nextSampleBarcode(tx, today);
      data.sampleBarcode = barcode;
      diff.sampleBarcode = { from: order.sampleBarcode, to: barcode };
    }
    if (action === "RELEASE") {
      const code = await nextReportCode(tx, today);
      data.reportCode = code;
      diff.reportCode = { from: order.reportCode, to: code };
    }

    // Optimistic concurrency guard: even with the advisory lock, refuse to
    // write when the caller was working from a stale version.
    const updated = await tx.labOrder.updateMany({
      where: { id, version: input.version },
      data: { ...(data as Prisma.LabOrderUpdateManyMutationInput), version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw AppError.conflict(
        "This order was updated by another staff member after you opened it. Refresh the order and try again.",
        "VERSION_CONFLICT",
      );
    }

    for (const item of plan.itemUpdates) {
      await tx.labOrderItem.update({
        where: { id: item.itemId },
        data: {
          resultValue: item.resultValue,
          resultUnit: item.resultUnit,
          referenceRange: item.referenceRange,
          flag: item.flag,
          enteredById: actor.id,
          enteredAt: now,
        },
      });
    }

    const testNames = order.items.map((i) => i.testName).join(", ");
    const branchName = order.branch.name;

    switch (action) {
      case "COLLECT_SAMPLE": {
        await notifyUsers(tx, [order.patient.userId], {
          type: "LAB_UPDATE",
          title: "Sample collected",
          body: `Your sample for order ${order.orderNumber} (${testNames}) was collected at ${branchName}. Sample barcode: ${data.sampleBarcode}. We will notify you as soon as the report is released.`,
          link: "/portal/reports",
        });
        await recordAudit(tx, {
          actor,
          entityType: "LabOrder",
          entityId: id,
          action: "COLLECT_SAMPLE",
          summary: `Collected sample for ${order.orderNumber} — ${order.patient.fullName} (barcode ${data.sampleBarcode})`,
          branchId: order.branchId,
          diff,
          ipAddress: actor.ip,
        });
        break;
      }
      case "START_PROCESSING": {
        await recordAudit(tx, {
          actor,
          entityType: "LabOrder",
          entityId: id,
          action: "START_PROCESSING",
          summary: `Started processing ${order.orderNumber} — ${testNames}`,
          branchId: order.branchId,
          diff,
          ipAddress: actor.ip,
        });
        break;
      }
      case "SUBMIT_RESULTS": {
        await notifyRole(tx, "PATHOLOGIST", order.branchId, {
          type: "LAB_UPDATE",
          title: "Report awaiting verification",
          body: `Order ${order.orderNumber} for ${order.patient.fullName} (${testNames}) was submitted by ${actor.fullName} and needs pathologist review.`,
          link: `/lab/${order.id}`,
        });
        await recordAudit(tx, {
          actor,
          entityType: "LabOrder",
          entityId: id,
          action: "SUBMIT_RESULTS",
          summary: `Submitted results for ${order.orderNumber} (${order.patient.fullName}) for pathologist verification`,
          branchId: order.branchId,
          diff,
          ipAddress: actor.ip,
        });
        break;
      }
      case "RELEASE": {
        await notifyUsers(tx, [order.patient.userId], {
          type: "REPORT_RELEASED",
          title: "Your lab report is ready",
          body: `Report ${data.reportCode} for order ${order.orderNumber} (${testNames}) has been verified by our pathologist and is now available in your portal.`,
          link: `/portal/reports/${order.id}`,
        });
        await notifyUsers(tx, [order.doctor?.user.id], {
          type: "LAB_UPDATE",
          title: "Lab report released",
          body: `${order.patient.fullName}'s report ${data.reportCode} (${order.orderNumber}) was verified and released by ${actor.fullName}.`,
          link: `/lab/${order.id}`,
        });
        await recordAudit(tx, {
          actor,
          entityType: "LabOrder",
          entityId: id,
          action: "RELEASE",
          summary: `Verified and released report ${data.reportCode} for ${order.orderNumber} (${order.patient.fullName})${input.reviewNote ? ` — note: ${input.reviewNote}` : ""}`,
          branchId: order.branchId,
          diff,
          ipAddress: actor.ip,
        });
        break;
      }
      case "REJECT": {
        await notifyUsers(tx, [order.submittedById], {
          type: "LAB_UPDATE",
          title: "Results returned for correction",
          body: `Order ${order.orderNumber} (${order.patient.fullName}) was returned by ${actor.fullName}: ${input.rejectionReason}`,
          link: `/lab/${order.id}`,
        });
        await recordAudit(tx, {
          actor,
          entityType: "LabOrder",
          entityId: id,
          action: "REJECT",
          summary: `Returned results for ${order.orderNumber} (${order.patient.fullName}) for correction: ${input.rejectionReason}`,
          branchId: order.branchId,
          reason: input.rejectionReason ?? null,
          diff,
          ipAddress: actor.ip,
        });
        break;
      }
      case "CANCEL": {
        let invoiceNote = "";
        if (order.invoice && order.invoice.status !== "CANCELLED") {
          await tx.invoice.update({
            where: { id: order.invoice.id },
            data: {
              status: "CANCELLED",
              cancellationReason: `Lab order cancelled: ${input.reason}`,
              cancelledAt: now,
              cancelledById: actor.id,
              version: { increment: 1 },
            },
          });
          invoiceNote = " The linked invoice was cancelled as well.";
          await recordAudit(tx, {
            actor,
            entityType: "Invoice",
            entityId: order.invoice.id,
            action: "CANCEL",
            summary: `Invoice ${order.invoice.invoiceNumber} cancelled because lab order ${order.orderNumber} was cancelled`,
            branchId: order.branchId,
            reason: input.reason ?? null,
            diff: { status: { from: order.invoice.status, to: "CANCELLED" } },
            ipAddress: actor.ip,
          });
        }
        await notifyUsers(tx, [order.patient.userId], {
          type: "LAB_UPDATE",
          title: "Lab order cancelled",
          body: `Order ${order.orderNumber} (${testNames}) was cancelled.${invoiceNote} Reason: ${input.reason}`,
          link: "/portal/invoices",
        });
        await recordAudit(tx, {
          actor,
          entityType: "LabOrder",
          entityId: id,
          action: "CANCEL",
          summary: `Cancelled lab order ${order.orderNumber} (${order.patient.fullName}): ${input.reason}`,
          branchId: order.branchId,
          reason: input.reason ?? null,
          diff,
          ipAddress: actor.ip,
        });
        break;
      }
    }
  });

  return getLabOrder(actor, id);
}

// ---------------------------------------------------------------------------
// Patient portal reports
// ---------------------------------------------------------------------------

export async function listOwnReports(actor: Actor) {
  assertRole(actor.role, ["PATIENT"]);
  if (!actor.patientId) throw AppError.forbidden("Your account is not linked to a patient record.");
  const rows = await prisma.labOrder.findMany({
    where: { patientId: actor.patientId, status: "RELEASED" },
    include: labListInclude,
    orderBy: { releasedAt: "desc" },
  });
  return { items: rows.map(serializeLabListRow) };
}

export async function getOwnReport(actor: Actor, id: string): Promise<LabOrderDetail> {
  assertRole(actor.role, ["PATIENT"]);
  return getLabOrder(actor, id);
}
