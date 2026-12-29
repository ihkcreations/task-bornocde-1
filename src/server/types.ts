import type { Role, SessionUser } from "@/lib/constants";

/** The authenticated principal carried through server-side business logic. */
export interface Actor {
  id: string;
  role: Role;
  fullName: string;
  branchId: string | null;
  doctorId?: string | null;
  patientId?: string | null;
  ip?: string | null;
}

export type { SessionUser };
