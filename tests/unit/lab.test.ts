import { describe, expect, it } from "vitest";
import { planLabTransition, LAB_TRANSITION_RULES, type LabAction, type LabOrderState } from "@/server/domain/lab";
import { AppError } from "@/server/errors";

const NOW = new Date("2026-12-29T06:00:00.000Z");
const TECH = { id: "usr_lab", role: "LAB_TECHNICIAN" as const };
const PATH = { id: "usr_path", role: "PATHOLOGIST" as const };
const DOCTOR = { id: "usr_doc", role: "DOCTOR" as const };
const RECEPTION = { id: "usr_rec", role: "RECEPTIONIST" as const };

function order(overrides: Partial<LabOrderState> = {}): LabOrderState {
  return {
    id: "lab_1",
    status: "ORDERED",
    version: 1,
    submittedById: null,
    invoice: { invoiceNumber: "INV-20261229-0001", status: "PAID", balanceDue: 0, paidAmount: 650 },
    items: [
      { id: "item_1", testName: "CBC", resultValue: null },
      { id: "item_2", testName: "FBS", resultValue: null },
    ],
    ...overrides,
  };
}

function expectAppError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    return error as AppError;
  }
  throw new Error(`Expected AppError ${code} but nothing was thrown`);
}

describe("collections require a fully paid invoice", () => {
  it("allows collection when the invoice is fully paid", () => {
    const plan = planLabTransition({ action: "COLLECT_SAMPLE", order: order(), actor: TECH, input: { version: 1 }, now: NOW });
    expect(plan.nextStatus).toBe("SAMPLE_COLLECTED");
    expect(plan.patch).toMatchObject({ status: "SAMPLE_COLLECTED", collectedById: TECH.id, collectedAt: NOW });
  });

  it("blocks an unpaid invoice", () => {
    const o = order({ invoice: { invoiceNumber: "INV-1", status: "UNPAID", balanceDue: 650, paidAmount: 0 } });
    const error = expectAppError(() => planLabTransition({ action: "COLLECT_SAMPLE", order: o, actor: TECH, input: { version: 1 } }), "PAYMENT_REQUIRED");
    expect(error.message).toMatch(/outstanding/i);
  });

  it("blocks a partially paid invoice until the balance reaches zero", () => {
    const o = order({ invoice: { invoiceNumber: "INV-2", status: "PARTIALLY_PAID", balanceDue: 300, paidAmount: 350 } });
    expectAppError(() => planLabTransition({ action: "COLLECT_SAMPLE", order: o, actor: TECH, input: { version: 1 } }), "PAYMENT_REQUIRED");
  });

  it("blocks a cancelled invoice", () => {
    const o = order({ invoice: { invoiceNumber: "INV-3", status: "CANCELLED", balanceDue: 0, paidAmount: 0 } });
    expectAppError(() => planLabTransition({ action: "COLLECT_SAMPLE", order: o, actor: TECH, input: { version: 1 } }), "INVOICE_CANCELLED");
  });
});

describe("role and state enforcement", () => {
  it("only lab technicians can collect samples", () => {
    expectAppError(() => planLabTransition({ action: "COLLECT_SAMPLE", order: order(), actor: DOCTOR, input: { version: 1 } }), "FORBIDDEN");
    expectAppError(() => planLabTransition({ action: "COLLECT_SAMPLE", order: order(), actor: PATH, input: { version: 1 } }), "FORBIDDEN");
  });

  it("rejects actions that do not match the current state", () => {
    expectAppError(() => planLabTransition({ action: "START_PROCESSING", order: order(), actor: TECH, input: { version: 1 } }), "INVALID_TRANSITION");
    expectAppError(() => planLabTransition({ action: "RELEASE", order: order({ status: "IN_PROGRESS", submittedById: TECH.id }), actor: PATH, input: { version: 1 } }), "INVALID_TRANSITION");
  });

  it("rejects stale versions with VERSION_CONFLICT", () => {
    const error = expectAppError(() => planLabTransition({ action: "COLLECT_SAMPLE", order: order({ version: 3 }), actor: TECH, input: { version: 2 } }), "VERSION_CONFLICT");
    expect(error.details).toEqual({ currentVersion: 3 });
  });
});

describe("result entry & verification", () => {
  const inProgress = () =>
    order({
      status: "IN_PROGRESS",
      version: 3,
      submittedById: null,
      items: [
        { id: "item_1", testName: "CBC", resultValue: null },
        { id: "item_2", testName: "FBS", resultValue: null },
      ],
    });

  it("requires a result for every test", () => {
    expectAppError(() => planLabTransition({ action: "SUBMIT_RESULTS", order: inProgress(), actor: TECH, input: { version: 3, results: [] } }), "RESULTS_REQUIRED");
    expectAppError(
      () => planLabTransition({ action: "SUBMIT_RESULTS", order: inProgress(), actor: TECH, input: { version: 3, results: [{ itemId: "item_1", resultValue: "6.8" }] } }),
      "RESULTS_INCOMPLETE",
    );
    expectAppError(
      () => planLabTransition({ action: "SUBMIT_RESULTS", order: inProgress(), actor: TECH, input: { version: 3, results: [{ itemId: "item_1", resultValue: "6.8" }, { itemId: "item_2", resultValue: "   " }] } }),
      "RESULTS_REQUIRED",
    );
  });

  it("rejects results for unknown or duplicate items", () => {
    expectAppError(
      () => planLabTransition({ action: "SUBMIT_RESULTS", order: inProgress(), actor: TECH, input: { version: 3, results: [{ itemId: "item_1", resultValue: "6.8" }, { itemId: "item_1", resultValue: "7.0" }, { itemId: "item_2", resultValue: "5.4" }] } }),
      "DUPLICATE_RESULT",
    );
  });

  it("submits trimmed results with flags for review", () => {
    const plan = planLabTransition({
      action: "SUBMIT_RESULTS",
      order: inProgress(),
      actor: TECH,
      input: {
        version: 3,
        results: [
          { itemId: "item_1", resultValue: " 6.8 ", flag: "NORMAL" },
          { itemId: "item_2", resultValue: "7.1", flag: "HIGH", referenceRange: "3.9–6.1" },
        ],
      },
      now: NOW,
    });
    expect(plan.nextStatus).toBe("AWAITING_REVIEW");
    expect(plan.patch).toMatchObject({
      status: "AWAITING_REVIEW",
      submittedById: TECH.id,
      submittedAt: NOW,
      rejectionReason: null,
      reviewedAt: null,
      reviewedById: null,
    });
    expect(plan.itemUpdates).toEqual([
      { itemId: "item_1", testName: "CBC", resultValue: "6.8", resultUnit: null, referenceRange: null, flag: "NORMAL" },
      { itemId: "item_2", testName: "FBS", resultValue: "7.1", resultUnit: null, referenceRange: "3.9–6.1", flag: "HIGH" },
    ]);
  });

  const awaiting = () =>
    order({
      status: "AWAITING_REVIEW",
      version: 4,
      submittedById: TECH.id,
      items: [
        { id: "item_1", testName: "CBC", resultValue: "6.8" },
        { id: "item_2", testName: "FBS", resultValue: "7.1" },
      ],
    });

  it("only pathologists can release or reject", () => {
    expectAppError(() => planLabTransition({ action: "RELEASE", order: awaiting(), actor: TECH, input: { version: 4 } }), "FORBIDDEN");
    expectAppError(() => planLabTransition({ action: "RELEASE", order: awaiting(), actor: DOCTOR, input: { version: 4 } }), "FORBIDDEN");
    expectAppError(() => planLabTransition({ action: "RELEASE", order: awaiting(), actor: RECEPTION, input: { version: 4 } }), "FORBIDDEN");
  });

  it("enforces separation of duties — the submitter can never verify their own results", () => {
    const selfPathologist = { id: TECH.id, role: "PATHOLOGIST" as const };
    expectAppError(() => planLabTransition({ action: "RELEASE", order: awaiting(), actor: selfPathologist, input: { version: 4 } }), "FORBIDDEN");
    expectAppError(() => planLabTransition({ action: "REJECT", order: awaiting(), actor: selfPathologist, input: { version: 4, rejectionReason: "Recheck" } }), "FORBIDDEN");
  });

  it("releases a verified report with review note", () => {
    const plan = planLabTransition({ action: "RELEASE", order: awaiting(), actor: PATH, input: { version: 4, reviewNote: "Correlate clinically" }, now: NOW });
    expect(plan.nextStatus).toBe("RELEASED");
    expect(plan.patch).toMatchObject({ status: "RELEASED", reviewedById: PATH.id, reviewedAt: NOW, releasedAt: NOW, reviewNote: "Correlate clinically" });
  });

  it("returns the order to the lab with a mandatory reason", () => {
    expectAppError(() => planLabTransition({ action: "REJECT", order: awaiting(), actor: PATH, input: { version: 4, rejectionReason: " " } }), "REASON_REQUIRED");
    const plan = planLabTransition({ action: "REJECT", order: awaiting(), actor: PATH, input: { version: 4, rejectionReason: "HbA1c unit looks wrong" }, now: NOW });
    expect(plan.nextStatus).toBe("IN_PROGRESS");
    expect(plan.patch).toEqual({
      status: "IN_PROGRESS",
      reviewedAt: NOW,
      reviewedById: PATH.id,
      rejectionReason: "HbA1c unit looks wrong",
      submittedAt: null,
      submittedById: null,
    });
  });
});

describe("cancellation rules", () => {
  it("cannot cancel once the invoice has payments — refund it first", () => {
    const o = order({ invoice: { invoiceNumber: "INV-9", status: "PAID", balanceDue: 0, paidAmount: 650 } });
    expectAppError(() => planLabTransition({ action: "CANCEL", order: o, actor: RECEPTION, input: { version: 1, reason: "Ordered by mistake" } }), "INVOICE_HAS_PAYMENTS");
  });

  it("cancels an unpaid ordered test with a reason (reception/admin only)", () => {
    const o = order({ invoice: { invoiceNumber: "INV-10", status: "UNPAID", balanceDue: 650, paidAmount: 0 } });
    const plan = planLabTransition({ action: "CANCEL", order: o, actor: RECEPTION, input: { version: 1, reason: "Duplicate order" } });
    expect(plan.nextStatus).toBe("CANCELLED");
    expectAppError(() => planLabTransition({ action: "CANCEL", order: o, actor: TECH, input: { version: 1, reason: "Duplicate order" } }), "FORBIDDEN");
    expectAppError(() => planLabTransition({ action: "CANCEL", order: o, actor: RECEPTION, input: { version: 1, reason: "" } }), "REASON_REQUIRED");
  });

  it("every action in the rule table maps to a coherent state", () => {
    for (const [action, rule] of Object.entries(LAB_TRANSITION_RULES) as [LabAction, (typeof LAB_TRANSITION_RULES)[LabAction]][]) {
      expect(rule.from.length).toBeGreaterThan(0);
      expect(rule.roles.length).toBeGreaterThan(0);
      expect(action).toBeTruthy();
    }
  });
});
