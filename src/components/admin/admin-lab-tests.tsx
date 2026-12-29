"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { FlaskConical, Pencil, Plus } from "lucide-react";
import { useToast } from "@/components/toast";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, LoadingBlock, Modal, PageHeader } from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/client";
import { formatMoney } from "@/lib/format";
import type { LabTestItem } from "@/lib/types";

export function AdminLabTests() {
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<{ tests: LabTestItem[] }>("/api/lab-tests?all=1");
  const [modal, setModal] = useState<{ mode: "create" } | { mode: "edit"; test: LabTestItem } | null>(null);
  const tests = data?.tests ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Lab test catalogue"
        description="Prices, sample types, units and reference ranges used for new orders. Existing orders keep a snapshot of the name and price captured when they were placed."
        actions={<Button onClick={() => setModal({ mode: "create" })}><Plus className="h-4 w-4" /> Add test</Button>}
      />

      {error && !data && <Alert tone="red" title="Could not load the catalogue">{errorMessage(error)}</Alert>}

      <Card className="overflow-hidden">
        {isLoading && !data ? (
          <LoadingBlock label="Loading test catalogue…" />
        ) : tests.length === 0 ? (
          <EmptyState icon={FlaskConical} title="No tests in the catalogue" description="Add tests so doctors and reception can order them." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="th">Code</th>
                  <th className="th">Test name</th>
                  <th className="th">Category</th>
                  <th className="th">Sample type</th>
                  <th className="th text-right">Price</th>
                  <th className="th">Turnaround</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tests.map((t) => (
                  <tr key={t.id} className="align-top hover:bg-slate-50/60">
                    <td className="td font-mono text-xs font-semibold text-slate-700">{t.code}</td>
                    <td className="td">
                      <p className="font-medium text-slate-900">{t.name}</p>
                      <p className="text-xs text-slate-500">{t.referenceRange ? `Ref: ${t.referenceRange}` : "No default range"}{t.unit ? ` · ${t.unit}` : ""}</p>
                    </td>
                    <td className="td text-xs text-slate-600">{t.category}</td>
                    <td className="td text-xs text-slate-600">{t.sampleType}</td>
                    <td className="td text-right font-medium text-slate-900">{formatMoney(t.price)}</td>
                    <td className="td text-xs text-slate-600">{t.turnaroundHours}h</td>
                    <td className="td">{t.isActive ? <Badge tone="green" dot>Active</Badge> : <Badge tone="slate" dot>Inactive</Badge>}</td>
                    <td className="td text-right">
                      <Button size="sm" variant="outline" onClick={() => setModal({ mode: "edit", test: t })}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {modal && (
        <LabTestModal
          test={modal.mode === "edit" ? modal.test : null}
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

function LabTestModal({ test, onClose, onSaved }: { test: LabTestItem | null; onClose: () => void; onSaved: (message: string) => void }) {
  const editing = Boolean(test);
  const [code, setCode] = useState(test?.code ?? "");
  const [name, setName] = useState(test?.name ?? "");
  const [category, setCategory] = useState(test?.category ?? "");
  const [sampleType, setSampleType] = useState(test?.sampleType ?? "");
  const [price, setPrice] = useState(test ? String(test.price) : "");
  const [turnaroundHours, setTurnaroundHours] = useState(test ? String(test.turnaroundHours) : "24");
  const [unit, setUnit] = useState(test?.unit ?? "");
  const [referenceRange, setReferenceRange] = useState(test?.referenceRange ?? "");
  const [isActive, setIsActive] = useState(test?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        category: category.trim(),
        sampleType: sampleType.trim(),
        price: Number(price),
        turnaroundHours: Number(turnaroundHours),
        unit: unit.trim() || null,
        referenceRange: referenceRange.trim() || null,
      };
      if (editing && test) {
        await apiFetch(`/api/lab-tests/${test.id}`, { method: "PATCH", body: { ...body, isActive } });
        onSaved(`${name} updated.`);
      } else {
        await apiFetch("/api/lab-tests", { method: "POST", body: { ...body, code: code.trim().toUpperCase() } });
        onSaved(`${name} added to the catalogue.`);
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
      title={editing ? `Edit ${test!.name}` : "Add a lab test"}
      description={editing ? `Code ${test!.code} · changes affect new orders only` : "Tests are grouped by category on the ordering screen."}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="lab-test-form" loading={saving}>{editing ? "Save test" : "Add test"}</Button>
        </>
      }
    >
      <form id="lab-test-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="red" title="Could not save the test">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Test code" htmlFor="test-code" required hint="Short unique code, e.g. HBA1C.">
            <Input id="test-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} disabled={editing} required placeholder="e.g. VITB12" className="font-mono uppercase" />
          </Field>
          <Field label="Category" htmlFor="test-category" required>
            <Input id="test-category" value={category} onChange={(e) => setCategory(e.target.value)} required placeholder="e.g. Biochemistry" />
          </Field>
          <Field label="Test name" htmlFor="test-name" required className="sm:col-span-2">
            <Input id="test-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Vitamin B12" />
          </Field>
          <Field label="Sample type" htmlFor="test-sample" required>
            <Input id="test-sample" value={sampleType} onChange={(e) => setSampleType(e.target.value)} required placeholder="e.g. Venous blood (plain)" />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Price (BDT)" htmlFor="test-price" required>
              <Input id="test-price" type="number" min={0} max={100000} step="10" value={price} onChange={(e) => setPrice(e.target.value)} required placeholder="500" />
            </Field>
            <Field label="Turnaround (hours)" htmlFor="test-turnaround" required>
              <Input id="test-turnaround" type="number" min={1} max={720} value={turnaroundHours} onChange={(e) => setTurnaroundHours(e.target.value)} required />
            </Field>
          </div>
          <Field label="Result unit (optional)" htmlFor="test-unit">
            <Input id="test-unit" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={40} placeholder="e.g. mg/dL" />
          </Field>
          <Field label="Reference range (optional)" htmlFor="test-range">
            <Input id="test-range" value={referenceRange} onChange={(e) => setReferenceRange(e.target.value)} maxLength={200} placeholder="e.g. 200–900 pg/mL" />
          </Field>
        </div>
        {editing && (
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 px-4 py-3 text-sm">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
            <span><span className="block font-medium text-slate-800">Available for new orders</span><span className="block text-xs text-slate-500">Inactive tests stay on existing orders and reports but cannot be selected for new orders.</span></span>
          </label>
        )}
      </form>
    </Modal>
  );
}
