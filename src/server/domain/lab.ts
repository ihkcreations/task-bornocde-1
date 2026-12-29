// Pure laboratory workflow state machine.
//
// ORDERED -> SAMPLE_COLLECTED -> IN_PROGRESS -> AWAITING_REVIEW -> RELEASED
//                (requires invoice PAID)   ^        |
//                                          +-- REJECT (reason required)
//
// Separation of duties: the technician who submits results can never verify
// and release the same report (enforced independently of the role check).

import type { InvoiceStatus, LabOrderStatus, ResultFlag, Role } from "@/lib/constants";
import { formatMoney } from "@/lib/format";
import { AppError } from "../errors";

export type LabAction = "COLLECT_SAMPLE" | "START_PROCESSING" | "SUBMIT_RESULTS" | "RELEASE" | "REJECT" | "CANCEL";

export interface LabOrderState {
  id: string;
  status: LabOrderStatus;
  version: number;
  submittedById: string | null;
  invoice: {
    invoiceNumber: string;
    status: InvoiceStatus;
    balanceDue: number;
    paidAmount: number;
  } | null;
  items: {
    id: string;
    testName: string;
    resultValue: string | null;
  }[];
}

export interface LabResultInput {
  itemId: string;
  resultValue: string;
  resultUnit?: string | null;
  referenceRange?: string | null;
  flag?: ResultFlag | null;
}

export interface LabTransitionInput {
  version: number;
  results?: LabResultInput[];
  reviewNote?: string | null;
  rejectionReason?: string | null;
  reason?: string | null;
}

export interface LabTransitionPlan {
  nextStatus: LabOrderStatus;
  /** Fields to write on the LabOrder row (version is incremented separately). */
  patch: Record<string, unknown>;
  itemUpdates: {
    itemId: string;
    testName: string;
    resultValue: string;
    resultUnit: string | null;
    referenceRange: string | null;
    flag: ResultFlag | null;
  }[];
}

export const LAB_TRANSITION_RULES: Record<
  LabAction,
  { from: LabOrderStatus[]; to: LabOrderStatus; roles: Role[]; label: string }
> = {
  COLLECT_SAMPLE: { from: ["ORDERED"], to: "SAMPLE_COLLECTED", roles: ["LAB_TECHNICIAN"], label: "Collect sample" },
  START_PROCESSING: { from: ["SAMPLE_COLLECTED"], to: "IN_PROGRESS", roles: ["LAB_TECHNICIAN"], label: "Start processing" },
  SUBMIT_RESULTS: { from: ["IN_PROGRESS"], to: "AWAITING_REVIEW", roles: ["LAB_TECHNICIAN"], label: "Submit results for review" },
  RELEASE: { from: ["AWAITING_REVIEW"], to: "RELEASED", roles: ["PATHOLOGIST"], label: "Verify & release report" },
  REJECT: { from: ["AWAITING_REVIEW"], to: "IN_PROGRESS", roles: ["PATHOLOGIST"], label: "Return for correction" },
  CANCEL: { from: ["ORDERED"], to: "CANCELLED", roles: ["RECEPTIONIST", "ADMIN"], label: "Cancel order" },
};

const STATUS_LABELS: Record<LabOrderStatus, string> = {
  ORDERED: "Ordered",
  SAMPLE_COLLECTED: "Sample collected",
  IN_PROGRESS: "Processing",
  AWAITING_REVIEW: "Awaiting review",
  RELEASED: "Released",
  CANCELLED: "Cancelled",
};

/**
 * Validates a requested lab workflow action against role, version, state and
 * business rules, and returns the state changes to apply. Throws AppError with
 * an actionable message when the action is not allowed.
 */
export function planLabTransition(args: {
  action: LabAction;
  order: LabOrderState;
  actor: { id: string; role: Role };
  input: LabTransitionInput;
  now?: Date;
}): LabTransitionPlan {
  const { action, order, actor, input } = args;
  const now = args.now ?? new Date();
  const rule = LAB_TRANSITION_RULES[action];
  if (!rule) throw AppError.badRequest("Unknown laboratory action.", "UNKNOWN_ACTION");

  if (!rule.roles.includes(actor.role)) {
    throw AppError.forbidden(
      action === "RELEASE" || action === "REJECT"
        ? "Only a pathologist can verify, release or return lab reports."
        : action === "CANCEL"
          ? "Only reception or an administrator can cancel a lab order."
          : "Only laboratory technicians can process samples and enter results.",
    );
  }

  if (input.version !== order.version) {
    throw AppError.conflict(
      "This order was updated by another staff member after you opened it. Refresh the order and try again.",
      "VERSION_CONFLICT",
      { currentVersion: order.version },
    );
  }

  if (!rule.from.includes(order.status)) {
    throw AppError.conflict(
      `"${rule.label}" is not available while the order is "${STATUS_LABELS[order.status]}".`,
      "INVALID_TRANSITION",
      { currentStatus: order.status },
    );
  }

  switch (action) {
    case "COLLECT_SAMPLE": {
      const invoice = order.invoice;
      if (!invoice) {
        throw AppError.unprocessable("No diagnostic invoice is linked to this order.", "INVOICE_MISSING");
      }
      if (invoice.status === "CANCELLED") {
        throw AppError.unprocessable(
          `Invoice ${invoice.invoiceNumber} was cancelled. The order can no longer be processed.`,
          "INVOICE_CANCELLED",
        );
      }
      if (invoice.status !== "PAID" || invoice.balanceDue > 0) {
        throw AppError.unprocessable(
          `Sample collection is on hold: invoice ${invoice.invoiceNumber} has ${formatMoney(invoice.balanceDue, { exact: true })} outstanding. Collect the full payment at reception first.`,
          "PAYMENT_REQUIRED",
          { invoiceNumber: invoice.invoiceNumber, balanceDue: invoice.balanceDue },
        );
      }
      return {
        nextStatus: "SAMPLE_COLLECTED",
        patch: { status: "SAMPLE_COLLECTED", collectedAt: now, collectedById: actor.id },
        itemUpdates: [],
      };
    }

    case "START_PROCESSING":
      return {
        nextStatus: "IN_PROGRESS",
        patch: { status: "IN_PROGRESS", processingStartedAt: now },
        itemUpdates: [],
      };

    case "SUBMIT_RESULTS": {
      const submitted = input.results ?? [];
      if (submitted.length === 0) {
        throw AppError.unprocessable("Enter results for every test before submitting for review.", "RESULTS_REQUIRED");
      }
      const byItemId = new Map<string, LabResultInput>();
      for (const result of submitted) {
        const value = result.resultValue?.trim();
        if (!value) {
          throw AppError.unprocessable("Every test needs a result value before submitting.", "RESULTS_REQUIRED");
        }
        if (byItemId.has(result.itemId)) {
          throw AppError.unprocessable("Duplicate result entries were submitted for the same test.", "DUPLICATE_RESULT");
        }
        byItemId.set(result.itemId, { ...result, resultValue: value });
      }
      const itemUpdates: LabTransitionPlan["itemUpdates"] = [];
      for (const item of order.items) {
        const entry = byItemId.get(item.id);
        if (!entry) {
          throw AppError.unprocessable(`Enter a result for "${item.testName}" before submitting.`, "RESULTS_INCOMPLETE");
        }
        itemUpdates.push({
          itemId: item.id,
          testName: item.testName,
          resultValue: entry.resultValue.trim(),
          resultUnit: entry.resultUnit?.trim() || null,
          referenceRange: entry.referenceRange?.trim() || null,
          flag: entry.flag ?? null,
        });
      }
      return {
        nextStatus: "AWAITING_REVIEW",
        patch: {
          status: "AWAITING_REVIEW",
          submittedAt: now,
          submittedById: actor.id,
          rejectionReason: null,
          reviewedAt: null,
          reviewedById: null,
        },
        itemUpdates,
      };
    }

    case "RELEASE": {
      if (actor.id === order.submittedById) {
        throw AppError.forbidden("The person who entered the results cannot also verify and release the report.");
      }
      const missing = order.items.filter((i) => !i.resultValue || !i.resultValue.trim());
      if (missing.length > 0) {
        throw AppError.unprocessable("All test results must be present before the report can be released.", "RESULTS_INCOMPLETE");
      }
      return {
        nextStatus: "RELEASED",
        patch: {
          status: "RELEASED",
          reviewedAt: now,
          reviewedById: actor.id,
          releasedAt: now,
          reviewNote: input.reviewNote?.trim() || null,
          rejectionReason: null,
        },
        itemUpdates: [],
      };
    }

    case "REJECT": {
      if (actor.id === order.submittedById) {
        throw AppError.forbidden("The person who entered the results cannot review their own submission.");
      }
      const reason = input.rejectionReason?.trim();
      if (!reason || reason.length < 3) {
        throw AppError.unprocessable("Please explain what needs to be corrected (at least 3 characters).", "REASON_REQUIRED");
      }
      return {
        nextStatus: "IN_PROGRESS",
        patch: {
          status: "IN_PROGRESS",
          reviewedAt: now,
          reviewedById: actor.id,
          rejectionReason: reason,
          submittedAt: null,
          submittedById: null,
        },
        itemUpdates: [],
      };
    }

    case "CANCEL": {
      const reason = input.reason?.trim();
      if (!reason || reason.length < 3) {
        throw AppError.unprocessable("Please provide a cancellation reason (at least 3 characters).", "REASON_REQUIRED");
      }
      const invoice = order.invoice;
      if (invoice && invoice.status !== "CANCELLED" && (invoice.paidAmount > 0 || invoice.status === "PAID")) {
        throw AppError.conflict(
          `Invoice ${invoice.invoiceNumber} already has payments recorded. Cancel and refund the invoice first, then cancel the order.`,
          "INVOICE_HAS_PAYMENTS",
        );
      }
      return {
        nextStatus: "CANCELLED",
        patch: { status: "CANCELLED" },
        itemUpdates: [],
      };
    }
  }
}
