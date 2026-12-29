import { prisma } from "../db";
import { assertRole } from "../access";
import { toNum, round2 } from "./serializers";
import { addDays, dayOfWeek, dhakaInstant, toDhakaDateString, todayDhaka } from "@/lib/format";
import type { AppointmentStatus, LabOrderStatus } from "@/lib/constants";
import type { Actor } from "../types";

export interface DashboardParams {
  branchId?: string | null;
  rangeDays?: number;
}

/**
 * Aggregated operational + financial snapshot for management and reception.
 * Admin sees every branch (optionally filtered); receptionists are always
 * scoped to their own branch.
 */
export async function getDashboard(actor: Actor, params: DashboardParams = {}) {
  assertRole(actor.role, ["ADMIN", "RECEPTIONIST"]);

  const today = todayDhaka();
  const rangeDays = params.rangeDays === 30 ? 30 : 7;
  const fromDate = addDays(today, -(rangeDays - 1));
  const branchScope = actor.role === "ADMIN" ? params.branchId || undefined : actor.branchId ?? "__none__";
  const branchWhere = branchScope ? { branchId: branchScope } : {};
  const invoiceBranchWhere = branchScope ? { branchId: branchScope } : {};

  const todayStart = dhakaInstant(today, "00:00");
  const tomorrowStart = dhakaInstant(addDays(today, 1), "00:00");
  const rangeStart = dhakaInstant(fromDate, "00:00");
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);

  const branches = await prisma.branch.findMany({
    where: branchScope ? { id: branchScope } : {},
    orderBy: { name: "asc" },
    select: { id: true, code: true, name: true, isActive: true },
  });

  const [
    todayAppointments,
    rangeAppointments,
    todayPayments,
    todayRefunds,
    rangePayments,
    rangeRefunds,
    openInvoices,
    rangeInvoices,
    labOrders,
    recentReleased,
    recentTestItems,
    doctors,
  ] = await Promise.all([
    prisma.appointment.findMany({
      where: { appointmentDate: today, ...branchWhere },
      select: {
        id: true,
        status: true,
        branchId: true,
        doctorId: true,
        checkedInAt: true,
        consultationStartedAt: true,
        completedAt: true,
        slotStart: true,
      },
    }),
    prisma.appointment.findMany({
      where: { appointmentDate: { gte: fromDate, lte: today }, ...branchWhere },
      select: { appointmentDate: true, status: true, branchId: true },
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: todayStart, lt: tomorrowStart }, invoice: invoiceBranchWhere },
      select: { amount: true, method: true, invoice: { select: { branchId: true, labOrderId: true, appointmentId: true } } },
    }),
    prisma.refund.findMany({
      where: { refundedAt: { gte: todayStart, lt: tomorrowStart }, invoice: invoiceBranchWhere },
      select: { amount: true, invoice: { select: { branchId: true } } },
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: rangeStart, lt: tomorrowStart }, invoice: invoiceBranchWhere },
      select: { amount: true, paidAt: true },
    }),
    prisma.refund.findMany({
      where: { refundedAt: { gte: rangeStart, lt: tomorrowStart }, invoice: invoiceBranchWhere },
      select: { amount: true, refundedAt: true },
    }),
    prisma.invoice.findMany({
      where: { status: { not: "CANCELLED" }, ...invoiceBranchWhere },
      select: { branchId: true, total: true, paidAmount: true },
    }),
    prisma.invoice.findMany({
      where: { createdAt: { gte: rangeStart, lt: tomorrowStart }, ...invoiceBranchWhere },
      select: { createdAt: true, status: true, total: true },
    }),
    prisma.labOrder.findMany({
      where: branchWhere,
      select: { id: true, status: true, branchId: true, createdAt: true, releasedAt: true },
    }),
    prisma.labOrder.findMany({
      where: { status: "RELEASED", releasedAt: { gte: thirtyDaysAgo }, ...branchWhere },
      select: { createdAt: true, releasedAt: true },
    }),
    prisma.labOrderItem.findMany({
      where: { labOrder: { createdAt: { gte: thirtyDaysAgo }, status: { not: "CANCELLED" }, ...branchWhere } },
      select: { testName: true },
    }),
    prisma.doctorProfile.findMany({
      where: { user: { isActive: true, role: "DOCTOR", ...(branchScope ? { branchId: branchScope } : {}) } },
      include: {
        user: { select: { fullName: true, branchId: true, branch: { select: { name: true } } } },
        schedules: { where: { isActive: true }, select: { dayOfWeek: true, startTime: true, endTime: true, slotMinutes: true } },
        overrides: { where: { date: today }, select: { type: true, startTime: true, endTime: true, reason: true } },
      },
      orderBy: { user: { fullName: "asc" } },
    }),
  ]);

  // -------------------------------------------------------------------------
  // Today's appointments
  // -------------------------------------------------------------------------
  const statusCounts: Record<AppointmentStatus, number> = {
    SCHEDULED: 0,
    CHECKED_IN: 0,
    IN_CONSULTATION: 0,
    COMPLETED: 0,
    CANCELLED: 0,
    NO_SHOW: 0,
    NEEDS_RESCHEDULE: 0,
  };
  for (const a of todayAppointments) statusCounts[a.status as AppointmentStatus] += 1;
  const closedToday = statusCounts.CANCELLED + statusCounts.NO_SHOW;
  const activeToday = todayAppointments.length - closedToday;

  const waits = todayAppointments
    .filter((a) => a.checkedInAt && a.consultationStartedAt)
    .map((a) => (new Date(a.consultationStartedAt!).getTime() - new Date(a.checkedInAt!).getTime()) / 60000)
    .filter((m) => m >= 0 && m < 600);
  const avgWaitMinutes = waits.length > 0 ? Math.round(waits.reduce((s, m) => s + m, 0) / waits.length) : null;

  // -------------------------------------------------------------------------
  // Money
  // -------------------------------------------------------------------------
  const todayCollected = round2(todayPayments.reduce((s, p) => s + toNum(p.amount), 0));
  const todayRefunded = round2(todayRefunds.reduce((s, r) => s + toNum(r.amount), 0));
  const outstandingTotal = round2(openInvoices.reduce((s, i) => s + Math.max(0, toNum(i.total) - toNum(i.paidAmount)), 0));

  const rangeCollected = round2(rangePayments.reduce((s, p) => s + toNum(p.amount), 0));
  const rangeRefunded = round2(rangeRefunds.reduce((s, r) => s + toNum(r.amount), 0));
  const rangeBilled = round2(rangeInvoices.filter((i) => i.status !== "CANCELLED").reduce((s, i) => s + toNum(i.total), 0));

  // -------------------------------------------------------------------------
  // Laboratory
  // -------------------------------------------------------------------------
  const labCounts: Record<LabOrderStatus, number> = {
    ORDERED: 0,
    SAMPLE_COLLECTED: 0,
    IN_PROGRESS: 0,
    AWAITING_REVIEW: 0,
    RELEASED: 0,
    CANCELLED: 0,
  };
  for (const o of labOrders) labCounts[o.status as LabOrderStatus] += 1;
  const pendingLab = labCounts.ORDERED + labCounts.SAMPLE_COLLECTED + labCounts.IN_PROGRESS + labCounts.AWAITING_REVIEW;
  const releasedToday = labOrders.filter(
    (o) => o.releasedAt && new Date(o.releasedAt).getTime() >= todayStart.getTime() && new Date(o.releasedAt).getTime() < tomorrowStart.getTime(),
  ).length;

  const turnaroundHours = recentReleased
    .map((o) => (o.releasedAt && o.createdAt ? (new Date(o.releasedAt).getTime() - new Date(o.createdAt).getTime()) / 3_600_000 : null))
    .filter((h): h is number => h !== null && Number.isFinite(h) && h >= 0 && h < 24 * 30);
  const avgTurnaroundHours = turnaroundHours.length > 0 ? turnaroundHours.reduce((s, h) => s + h, 0) / turnaroundHours.length : null;

  const testCounts = new Map<string, number>();
  for (const item of recentTestItems) {
    testCounts.set(item.testName, (testCounts.get(item.testName) ?? 0) + 1);
  }
  const topTests = [...testCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  // -------------------------------------------------------------------------
  // Doctors on duty today
  // -------------------------------------------------------------------------
  const todayDow = dayOfWeek(today);
  const doctorsToday = doctors.map((d) => {
    const override = d.overrides[0] ?? null;
    const hasRegularSession = d.schedules.some((s) => s.dayOfWeek === todayDow);
    const onDuty = override ? override.type === "MODIFIED_HOURS" : hasRegularSession;
    const appts = todayAppointments.filter((a) => a.doctorId === d.id);
    const active = appts.filter((a) => a.status !== "CANCELLED" && a.status !== "NO_SHOW");
    const inConsultation = appts.some((a) => a.status === "IN_CONSULTATION");
    const waiting = appts.filter((a) => a.status === "CHECKED_IN").length;
    const completed = appts.filter((a) => a.status === "COMPLETED").length;
    const upcoming = active
      .filter((a) => a.status === "SCHEDULED")
      .map((a) => new Date(a.slotStart).getTime())
      .sort((a, b) => a - b)[0];
    return {
      id: d.id,
      fullName: d.user.fullName,
      specialization: d.specialization,
      branchId: d.user.branchId,
      branchName: d.user.branch?.name ?? null,
      onDuty,
      status: inConsultation ? ("IN_CONSULTATION" as const) : onDuty ? ("AVAILABLE" as const) : ("OFF_DUTY" as const),
      statusNote: override
        ? override.type === "DAY_OFF"
          ? `Day off — ${override.reason}`
          : `Modified hours ${override.startTime}–${override.endTime} — ${override.reason}`
        : hasRegularSession
          ? null
          : "No session scheduled today",
      appointmentsToday: active.length,
      completedToday: completed,
      waitingNow: waiting,
      inConsultation,
      nextSlotStart: upcoming ? new Date(upcoming).toISOString() : null,
    };
  });

  // -------------------------------------------------------------------------
  // Trend series
  // -------------------------------------------------------------------------
  const trendMap = new Map<string, { date: string; appointments: number; completed: number; collected: number; refunds: number; revenue: number; labOrders: number }>();
  for (let d = fromDate; d <= today; d = addDays(d, 1)) {
    trendMap.set(d, { date: d, appointments: 0, completed: 0, collected: 0, refunds: 0, revenue: 0, labOrders: 0 });
  }
  for (const a of rangeAppointments) {
    if (a.status === "CANCELLED") continue;
    const bucket = trendMap.get(a.appointmentDate);
    if (!bucket) continue;
    bucket.appointments += 1;
    if (a.status === "COMPLETED") bucket.completed += 1;
  }
  for (const p of rangePayments) {
    const bucket = trendMap.get(toDhakaDateString(p.paidAt));
    if (bucket) bucket.collected = round2(bucket.collected + toNum(p.amount));
  }
  for (const r of rangeRefunds) {
    const bucket = trendMap.get(toDhakaDateString(r.refundedAt));
    if (bucket) bucket.refunds = round2(bucket.refunds + toNum(r.amount));
  }
  for (const o of labOrders) {
    if (o.status === "CANCELLED") continue;
    const createdDate = toDhakaDateString(o.createdAt);
    const bucket = trendMap.get(createdDate);
    if (bucket) bucket.labOrders += 1;
  }
  const trend = [...trendMap.values()].map((b) => ({ ...b, revenue: round2(b.collected - b.refunds) }));
  const peak = Math.max(1, ...trend.map((t) => Math.max(t.appointments, t.revenue, t.labOrders)));

  // -------------------------------------------------------------------------
  // Branch breakdown
  // -------------------------------------------------------------------------
  const branchRows = branches.map((b) => {
    const appts = todayAppointments.filter((a) => a.branchId === b.id);
    const active = appts.filter((a) => a.status !== "CANCELLED" && a.status !== "NO_SHOW");
    const collected = todayPayments.filter((p) => p.invoice?.branchId === b.id).reduce((s, p) => s + toNum(p.amount), 0);
    const refunded = todayRefunds.filter((r) => r.invoice?.branchId === b.id).reduce((s, r) => s + toNum(r.amount), 0);
    const branchLab = labOrders.filter((o) => o.branchId === b.id);
    const branchDocs = doctorsToday.filter((d) => d.branchId === b.id);
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      isActive: b.isActive,
      appointmentsToday: active.length,
      completedToday: appts.filter((a) => a.status === "COMPLETED").length,
      waitingNow: appts.filter((a) => a.status === "CHECKED_IN").length,
      inConsultation: appts.filter((a) => a.status === "IN_CONSULTATION").length,
      revenueToday: round2(collected - refunded),
      outstanding: round2(openInvoices.filter((i) => i.branchId === b.id).reduce((s, i) => s + Math.max(0, toNum(i.total) - toNum(i.paidAmount)), 0)),
      pendingLab: branchLab.filter((o) => ["ORDERED", "SAMPLE_COLLECTED", "IN_PROGRESS", "AWAITING_REVIEW"].includes(o.status)).length,
      awaitingReview: branchLab.filter((o) => o.status === "AWAITING_REVIEW").length,
      doctorsOnDuty: branchDocs.filter((d) => d.onDuty).length,
      doctorsTotal: branchDocs.length,
    };
  });

  const rangeLabOrders = labOrders.filter(
    (o) => o.status !== "CANCELLED" && new Date(o.createdAt).getTime() >= rangeStart.getTime() && new Date(o.createdAt).getTime() < tomorrowStart.getTime(),
  ).length;
  const rangeCompleted = rangeAppointments.filter((a) => a.status === "COMPLETED").length;

  return {
    generatedAt: new Date().toISOString(),
    today,
    rangeDays,
    range: { from: fromDate, to: today },
    scope: { branchId: branchScope ?? null },
    branches: branchRows,
    todayStats: {
      total: todayAppointments.length,
      active: activeToday,
      scheduled: statusCounts.SCHEDULED,
      checkedIn: statusCounts.CHECKED_IN,
      inConsultation: statusCounts.IN_CONSULTATION,
      completed: statusCounts.COMPLETED,
      cancelled: statusCounts.CANCELLED,
      noShow: statusCounts.NO_SHOW,
      needsReschedule: statusCounts.NEEDS_RESCHEDULE,
      waitingNow: statusCounts.CHECKED_IN,
      avgWaitMinutes,
      revenueToday: round2(todayCollected - todayRefunded),
      collectedToday: todayCollected,
      refundedToday: todayRefunded,
      outstandingTotal,
    },
    rangeStats: {
      appointments: rangeAppointments.filter((a) => a.status !== "CANCELLED").length,
      completed: rangeCompleted,
      completionRate: rangeAppointments.filter((a) => a.status !== "CANCELLED").length > 0
        ? Math.round((rangeCompleted / rangeAppointments.filter((a) => a.status !== "CANCELLED").length) * 100)
        : 0,
      billed: rangeBilled,
      collected: rangeCollected,
      refunded: rangeRefunded,
      netCollected: round2(rangeCollected - rangeRefunded),
      labOrders: rangeLabOrders,
    },
    laboratory: {
      pending: pendingLab,
      awaitingReview: labCounts.AWAITING_REVIEW,
      releasedToday,
      avgTurnaroundHours: avgTurnaroundHours !== null ? Math.round(avgTurnaroundHours * 10) / 10 : null,
      statusCounts: labCounts,
      topTests,
    },
    doctorsToday,
    trend,
    trendPeak: peak,
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboard>>;
