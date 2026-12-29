import { AppError } from "./errors";
import type { Role } from "@/lib/constants";

export function roleLabel(role: string): string {
  return role.charAt(0) + role.slice(1).toLowerCase().replace(/_/g, " ");
}

export function assertRole(role: Role, allowed: Role[], message?: string): void {
  if (!allowed.includes(role)) {
    throw AppError.forbidden(message ?? "Your role does not allow this action.");
  }
}

/**
 * Branch isolation: staff can only touch records at their assigned branch.
 * Administrators are cross-branch and can act anywhere.
 */
export function assertBranchAccess(
  actor: { role: Role; branchId: string | null },
  branchId: string | null | undefined,
  message?: string,
): void {
  if (actor.role === "ADMIN") return;
  if (!branchId || actor.branchId !== branchId) {
    throw AppError.forbidden(message ?? "You can only access records for your assigned branch.");
  }
}

/**
 * Returns the branch filter to apply to list queries:
 * - Admin: the requested branch (or all branches when omitted)
 * - Everyone else: always their own branch
 */
export function resolveBranchScope(
  actor: { role: Role; branchId: string | null },
  requestedBranchId?: string | null,
): string | undefined {
  if (actor.role === "ADMIN") return requestedBranchId || undefined;
  return actor.branchId ?? "__no_branch__";
}
