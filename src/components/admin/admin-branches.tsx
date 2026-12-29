"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Building2, MapPin, Pencil, Phone, Plus } from "lucide-react";
import { useToast } from "@/components/toast";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, LoadingBlock, Modal, PageHeader } from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/client";
import type { BranchItem } from "@/lib/types";

export function AdminBranches() {
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<{ branches: BranchItem[] }>("/api/admin/branches");
  const [modal, setModal] = useState<{ mode: "create" } | { mode: "edit"; branch: BranchItem } | null>(null);
  const branches = data?.branches ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Branches"
        description="Every branch shares one patient registry and doctor pool. Staff and appointments are isolated to their branch; administrators see everything."
        actions={<Button onClick={() => setModal({ mode: "create" })}><Plus className="h-4 w-4" /> Add branch</Button>}
      />

      {error && !data && <Alert tone="red" title="Could not load branches">{errorMessage(error)}</Alert>}

      {isLoading && !data ? (
        <LoadingBlock label="Loading branches…" />
      ) : branches.length === 0 ? (
        <EmptyState icon={Building2} title="No branches yet" description="Add your first clinic branch." />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {branches.map((b) => (
            <Card key={b.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">{b.code}</p>
                  <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">{b.name}</h2>
                </div>
                {b.isActive ? <Badge tone="green" dot>Active</Badge> : <Badge tone="slate" dot>Inactive</Badge>}
              </div>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-600">
                <li className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> {b.address}</li>
                <li className="flex items-start gap-2"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> {b.phone}</li>
                {b.email && <li className="text-xs text-slate-500">{b.email}</li>}
              </ul>
              <div className="mt-4 flex justify-end border-t border-slate-100 pt-4">
                <Button size="sm" variant="outline" onClick={() => setModal({ mode: "edit", branch: b })}><Pencil className="h-3.5 w-3.5" /> Edit branch</Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {modal && (
        <BranchModal
          branch={modal.mode === "edit" ? modal.branch : null}
          onClose={() => setModal(null)}
          onSaved={(message) => {
            toast.success(message);
            setModal(null);
            void mutate();
          }}
        />
      )}
    </div>
  );
}

function BranchModal({ branch, onClose, onSaved }: { branch: BranchItem | null; onClose: () => void; onSaved: (message: string) => void }) {
  const editing = Boolean(branch);
  const [code, setCode] = useState(branch?.code ?? "");
  const [name, setName] = useState(branch?.name ?? "");
  const [address, setAddress] = useState(branch?.address ?? "");
  const [phone, setPhone] = useState(branch?.phone ?? "");
  const [email, setEmail] = useState(branch?.email ?? "");
  const [isActive, setIsActive] = useState(branch?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (editing && branch) {
        await apiFetch(`/api/admin/branches/${branch.id}`, {
          method: "PATCH",
          body: { name: name.trim(), address: address.trim(), phone: phone.trim(), email: email.trim() || null, isActive },
        });
        onSaved(`Branch ${name} updated.`);
      } else {
        await apiFetch("/api/admin/branches", {
          method: "POST",
          body: { code: code.trim(), name: name.trim(), address: address.trim(), phone: phone.trim(), email: email.trim() || undefined },
        });
        onSaved(`Branch ${name} created.`);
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
      title={editing ? `Edit ${branch!.name}` : "Add a branch"}
      description={editing ? `Code ${branch!.code} is permanent — it prefixes reference numbers and audit entries.` : "The branch code is a short unique identifier such as MIRPUR or CHATTOGRAM."}
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="branch-form" loading={saving}>{editing ? "Save branch" : "Create branch"}</Button>
        </>
      }
    >
      <form id="branch-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="red" title="Could not save branch">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Branch code" htmlFor="branch-code" required hint="Letters, numbers and dashes.">
            <Input id="branch-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} disabled={editing} required placeholder="e.g. MIRPUR" className="uppercase" />
          </Field>
          <Field label="Phone" htmlFor="branch-phone" required>
            <Input id="branch-phone" value={phone} onChange={(e) => setPhone(e.target.value)} required inputMode="tel" placeholder="01700000104" />
          </Field>
          <Field label="Branch name" htmlFor="branch-name" required className="sm:col-span-2">
            <Input id="branch-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. MediFlow Mirpur" />
          </Field>
          <Field label="Address" htmlFor="branch-address" required className="sm:col-span-2">
            <Input id="branch-address" value={address} onChange={(e) => setAddress(e.target.value)} required placeholder="House, road, area, city" />
          </Field>
          <Field label="Email (optional)" htmlFor="branch-email" className="sm:col-span-2">
            <Input id="branch-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="branch@mediflow.test" />
          </Field>
        </div>
        {editing && (
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 px-4 py-3 text-sm">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
            <span><span className="block font-medium text-slate-800">Branch is active</span><span className="block text-xs text-slate-500">A branch with active staff or upcoming appointments cannot be deactivated until those are reassigned.</span></span>
          </label>
        )}
      </form>
    </Modal>
  );
}
