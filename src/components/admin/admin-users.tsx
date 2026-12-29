"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Pencil, ShieldCheck, UserPlus, Users } from "lucide-react";
import { useSession } from "@/components/session-context";
import { useToast } from "@/components/toast";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  RoleBadge,
  Select,
  cn,
} from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/client";
import { DOCTOR_DESIGNATIONS, ROLE_SHORT_LABELS, type Role } from "@/lib/constants";
import { formatDateTime, relativeTime } from "@/lib/format";
import type { BranchItem, StaffMember } from "@/lib/types";

const STAFF_ROLE_OPTIONS: Role[] = ["RECEPTIONIST", "DOCTOR", "LAB_TECHNICIAN", "PATHOLOGIST", "ADMIN"];

export function AdminUsers() {
  const user = useSession();
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<{ staff: StaffMember[] }>("/api/admin/users");
  const { data: branchData } = useSWR<{ branches: BranchItem[] }>("/api/admin/branches");
  const branches = useMemo(() => (branchData?.branches ?? []).filter((b) => b.isActive), [branchData]);

  const [modal, setModal] = useState<{ mode: "create" } | { mode: "edit"; member: StaffMember } | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<StaffMember | null>(null);
  const [busy, setBusy] = useState(false);

  async function reactivate(member: StaffMember) {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/users/${member.id}`, { method: "PATCH", body: { isActive: true } });
      toast.success(`${member.fullName}'s account reactivated.`);
      void mutate();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deactivate() {
    if (!deactivateTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/users/${deactivateTarget.id}`, { method: "PATCH", body: { isActive: false } });
      toast.success(`${deactivateTarget.fullName}'s account deactivated and all sessions revoked.`);
      setDeactivateTarget(null);
      void mutate();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const staff = useMemo(() => data?.staff ?? [], [data]);
  const grouped = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of staff) counts[s.role] = (counts[s.role] ?? 0) + 1;
    return counts;
  }, [staff]);

  return (
    <div>
      <PageHeader
        title="Staff accounts"
        eyebrow="Administration"
        description="Create and manage access for every role. Deactivating an account or resetting its password revokes active sessions immediately."
        actions={<Button onClick={() => setModal({ mode: "create" })}><UserPlus className="h-4 w-4" /> Add staff</Button>}
      />

      <div className="mb-5 flex flex-wrap gap-2">
        {STAFF_ROLE_OPTIONS.map((role) => (
          <Badge key={role} tone="slate">{ROLE_SHORT_LABELS[role]}: <span className="font-semibold text-slate-800">{grouped[role] ?? 0}</span></Badge>
        ))}
      </div>

      {error && !data && <Alert tone="red" title="Could not load staff">{errorMessage(error)}</Alert>}

      <Card className="overflow-hidden">
        {isLoading && !data ? (
          <LoadingBlock label="Loading staff accounts…" />
        ) : staff.length === 0 ? (
          <EmptyState icon={Users} title="No staff accounts" description="Add the first staff member to get started." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="th">Staff member</th>
                  <th className="th">Role</th>
                  <th className="th">Branch</th>
                  <th className="th">Status</th>
                  <th className="th">Last sign-in</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.map((m) => {
                  const locked = m.lockedUntil && new Date(m.lockedUntil).getTime() > Date.now();
                  const isSelf = m.id === user.id;
                  return (
                    <tr key={m.id} className="align-top hover:bg-slate-50/60">
                      <td className="td">
                        <p className="font-medium text-slate-900">{m.fullName} {isSelf && <span className="ml-1 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">You</span>}</p>
                        <p className="text-xs text-slate-500">{m.email}{m.phone ? ` · ${m.phone}` : ""}</p>
                        {m.specialization && <p className="text-xs text-slate-500">{m.specialization}{m.consultationFee !== null ? ` · ${m.consultationFee}৳` : ""}</p>}
                      </td>
                      <td className="td"><RoleBadge role={m.role} /></td>
                      <td className="td text-sm text-slate-600">{m.branchName ?? <span className="text-slate-400">All branches</span>}</td>
                      <td className="td">
                        <div className="flex flex-col items-start gap-1">
                          {m.isActive ? <Badge tone="green" dot>Active</Badge> : <Badge tone="slate" dot>Inactive</Badge>}
                          {locked && <Badge tone="red">Locked until {formatDateTime(m.lockedUntil)}</Badge>}
                        </div>
                      </td>
                      <td className="td whitespace-nowrap text-xs text-slate-500">{m.lastLoginAt ? <span title={formatDateTime(m.lastLoginAt)}>{relativeTime(m.lastLoginAt)}</span> : "Never"}</td>
                      <td className="td">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {m.doctorId && (
                            <Link href={`/schedules?doctorId=${m.doctorId}`} className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100">Schedule &amp; fee</Link>
                          )}
                          <Button size="sm" variant="outline" onClick={() => setModal({ mode: "edit", member: m })}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                          {m.isActive ? (
                            <Button size="sm" variant="dangerOutline" disabled={isSelf} title={isSelf ? "You cannot deactivate your own account" : undefined} onClick={() => setDeactivateTarget(m)}>Deactivate</Button>
                          ) : (
                            <Button size="sm" variant="outline" loading={busy} onClick={() => void reactivate(m)}>Reactivate</Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {modal && (
        <StaffModal
          member={modal.mode === "edit" ? modal.member : null}
          branches={branches}
          onClose={() => setModal(null)}
          onSaved={(message) => {
            toast.success(message);
            setModal(null);
            void mutate();
          }}
        />
      )}

      {deactivateTarget && (
        <ConfirmDialog
          open
          onClose={() => setDeactivateTarget(null)}
          onConfirm={() => void deactivate()}
          title={`Deactivate ${deactivateTarget.fullName}?`}
          description={`${deactivateTarget.roleLabel} · ${deactivateTarget.email}`}
          confirmLabel="Deactivate account"
          tone="danger"
          loading={busy}
        >
          <p className="text-sm text-slate-600">The account can no longer sign in and all of its active sessions are revoked immediately. Historical records and audit entries remain intact. You can reactivate the account later.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function StaffModal({ member, branches, onClose, onSaved }: { member: StaffMember | null; branches: BranchItem[]; onClose: () => void; onSaved: (message: string) => void }) {
  const editing = Boolean(member);
  const [fullName, setFullName] = useState(member?.fullName ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [role, setRole] = useState<Role>(member?.role ?? "RECEPTIONIST");
  const [branchId, setBranchId] = useState(member?.branchId ?? "");
  const [password, setPassword] = useState("");
  const [isActive, setIsActive] = useState(member?.isActive ?? true);
  const [specialization, setSpecialization] = useState(member?.specialization ?? "");
  const [qualifications, setQualifications] = useState("");
  const [consultationFee, setConsultationFee] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isDoctorRole = role === "DOCTOR";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (editing && member) {
        await apiFetch(`/api/admin/users/${member.id}`, {
          method: "PATCH",
          body: {
            fullName: fullName.trim(),
            phone: phone.trim() || "",
            branchId: branchId || null,
            isActive,
            password: password.trim() ? password : undefined,
          },
        });
        onSaved(`${fullName}'s account updated${password.trim() ? " — password reset and sessions revoked" : ""}.`);
      } else {
        await apiFetch("/api/admin/users", {
          method: "POST",
          body: {
            fullName: fullName.trim(),
            email: email.trim(),
            phone: phone.trim() || undefined,
            role,
            branchId: branchId || undefined,
            password,
            specialization: isDoctorRole ? specialization.trim() : undefined,
            qualifications: isDoctorRole ? qualifications.trim() : undefined,
            consultationFee: isDoctorRole ? Number(consultationFee) : undefined,
          },
        });
        onSaved(`${role === "DOCTOR" ? "Doctor" : "Staff"} account created for ${fullName}. Share the initial password securely — it is not shown again.`);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? `Edit ${member!.fullName}` : "Add a staff account"}
      description={editing ? `${member!.roleLabel} · ${member!.email}` : "Staff can sign in immediately with the password you set. Passwords must be at least 8 characters with a letter and a number."}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="staff-form" loading={saving}>{editing ? "Save changes" : "Create account"}</Button>
        </>
      }
    >
      <form id="staff-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="red" title={editing ? "Could not update account" : "Could not create account"}>{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="staff-name" required>
            <Input id="staff-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required placeholder="As it should appear to patients" />
          </Field>
          {!editing ? (
            <Field label="Email address" htmlFor="staff-email" required hint="Used to sign in.">
              <Input id="staff-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="name@mediflow.test" />
            </Field>
          ) : (
            <Field label="Email address" hint="Email cannot be changed after creation.">
              <Input value={email} disabled />
            </Field>
          )}
          <Field label="Phone (optional)" htmlFor="staff-phone">
            <Input id="staff-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="01712345678" />
          </Field>
          {!editing ? (
            <Field label="Role" htmlFor="staff-role" required>
              <Select id="staff-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {STAFF_ROLE_OPTIONS.map((r) => <option key={r} value={r}>{ROLE_SHORT_LABELS[r] === "Lab Tech" ? "Lab Technician" : ROLE_SHORT_LABELS[r] === "Admin" ? "Administrator" : r === "PATHOLOGIST" ? "Pathologist (lab reviewer)" : ROLE_SHORT_LABELS[r]}</option>)}
              </Select>
            </Field>
          ) : (
            <Field label="Role" hint="Roles are fixed after creation to protect the audit trail.">
              <Input value={member!.roleLabel} disabled />
            </Field>
          )}
          <Field label="Branch" htmlFor="staff-branch" required={role !== "ADMIN"} hint={role === "ADMIN" ? "Administrators oversee every branch — leave empty." : "Staff only see and act on records at their branch."} className="sm:col-span-2">
            <Select id="staff-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} disabled={role === "ADMIN" && !editing}>
              <option value="">{role === "ADMIN" ? "All branches (head office)" : "Select a branch"}</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>

          {!editing && isDoctorRole && (
            <>
              <Field label="Specialization" htmlFor="staff-spec" required>
                <Input id="staff-spec" list="specializations" value={specialization} onChange={(e) => setSpecialization(e.target.value)} required placeholder="e.g. Medicine Specialist" />
                <datalist id="specializations">
                  {DOCTOR_DESIGNATIONS.map((d) => <option key={d} value={d} />)}
                </datalist>
              </Field>
              <Field label="Consultation fee (BDT)" htmlFor="staff-fee" required>
                <Input id="staff-fee" type="number" min={0} max={100000} step={50} value={consultationFee} onChange={(e) => setConsultationFee(e.target.value)} required placeholder="800" />
              </Field>
              <Field label="Qualifications" htmlFor="staff-qual" required className="sm:col-span-2">
                <Input id="staff-qual" value={qualifications} onChange={(e) => setQualifications(e.target.value)} required placeholder="e.g. MBBS, FCPS (Internal Medicine)" />
              </Field>
            </>
          )}

          <Field label={editing ? "Reset password (optional)" : "Initial password"} htmlFor="staff-password" required={!editing} hint={editing ? "Leave blank to keep the current password. Setting one revokes the user's sessions." : "At least 8 characters, with a letter and a number."} className="sm:col-span-2">
            <Input id="staff-password" type="text" value={password} onChange={(e) => setPassword(e.target.value)} required={!editing} autoComplete="new-password" placeholder={editing ? "Leave blank to keep unchanged" : "e.g. Medi@2027"} className="font-mono" />
          </Field>
        </div>

        {editing && (
          <label className={cn("flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm", isActive ? "border-slate-200" : "border-amber-200 bg-amber-50")}>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
            <span>
              <span className="block font-medium text-slate-800">Account is active</span>
              <span className="block text-xs text-slate-500">When unchecked, the user cannot sign in and all their sessions are revoked immediately.</span>
            </span>
          </label>
        )}

        {editing && member?.doctorId && (
          <Alert tone="blue" icon={ShieldCheck}>
            Specialization, qualifications, consultation fee and bio are managed from{" "}
            <Link href={`/schedules?doctorId=${member.doctorId}`} className="font-semibold underline">Doctors &amp; schedules → Profile &amp; fee</Link>.
          </Alert>
        )}
      </form>
    </Modal>
  );
}
