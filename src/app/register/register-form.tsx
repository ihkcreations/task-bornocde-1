"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { ArrowLeft, ArrowRight, CalendarCheck2, HeartPulse, ShieldCheck, Wifi } from "lucide-react";
import { apiFetch, errorMessage } from "@/lib/client";
import { BLOOD_GROUPS, GENDERS, GENDER_LABELS, type Gender } from "@/lib/constants";
import type { BranchItem } from "@/lib/types";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";

export function RegisterForm() {
  const router = useRouter();
  const { data: branchData } = useSWR<{ branches: BranchItem[] }>("/api/branches");
  const branches = branchData?.branches ?? [];

  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    password: "",
    confirmPassword: "",
    gender: "MALE" as Gender,
    dateOfBirth: "",
    bloodGroup: "",
    address: "",
    branchId: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (!form.branchId) {
      const preferred = branches[0]?.id;
      if (!preferred) {
        setError("No branch is available right now. Please try again shortly.");
        return;
      }
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<{ redirectTo: string; linkedExistingRecord: boolean }>("/api/auth/register", {
        method: "POST",
        body: {
          fullName: form.fullName,
          phone: form.phone,
          email: form.email,
          password: form.password,
          gender: form.gender,
          dateOfBirth: form.dateOfBirth,
          bloodGroup: form.bloodGroup || undefined,
          address: form.address || undefined,
          branchId: form.branchId || branches[0]?.id,
        },
      });
      router.replace(result.redirectTo);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50/70 via-white to-white">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <HeartPulse className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-lg font-semibold tracking-tight text-slate-900">MediFlow</span>
          </Link>
          <Link href="/login" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-4 w-4" /> Back to sign in
          </Link>
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
          <div className="lg:sticky lg:top-8">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Patient portal</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Your visits, queue and reports in one place.</h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Create a portal account to book appointments, follow your live serial number from anywhere in the clinic, and read your lab reports as soon as they are released.
            </p>
            <ul className="mt-6 space-y-3 text-sm text-slate-700">
              <li className="flex items-start gap-2.5"><CalendarCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Book or reschedule in seconds — slots reflect the doctor&apos;s real schedule.</li>
              <li className="flex items-start gap-2.5"><Wifi className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Watch your position in the queue and estimated time live.</li>
              <li className="flex items-start gap-2.5"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> Reports stay private until a pathologist verifies and releases them.</li>
            </ul>
            <Alert tone="blue" className="mt-6">
              <span className="font-semibold">Already a patient at one of our centres?</span> Use the same full name and phone number you gave at reception. We&apos;ll link this portal account to your existing medical record instead of creating a duplicate.
            </Alert>
          </div>

          <form onSubmit={onSubmit} className="card space-y-4 p-5 sm:p-6" noValidate>
            {error && (
              <Alert tone="red" title="Could not create your account">
                {error}
              </Alert>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="fullName" required className="sm:col-span-2">
                <Input id="fullName" value={form.fullName} onChange={(e) => set("fullName", e.target.value)} placeholder="As printed on your ID" autoComplete="name" required minLength={2} />
              </Field>
              <Field label="Mobile number" htmlFor="phone" required hint="Use the same number you registered with at reception, if any.">
                <Input id="phone" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="01712345678" inputMode="tel" autoComplete="tel" required />
              </Field>
              <Field label="Email address" htmlFor="email" required>
                <Input id="email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="you@example.com" autoComplete="email" required />
              </Field>
              <Field label="Gender" htmlFor="gender" required>
                <Select id="gender" value={form.gender} onChange={(e) => set("gender", e.target.value as Gender)}>
                  {GENDERS.map((g) => (
                    <option key={g} value={g}>{GENDER_LABELS[g]}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Date of birth" htmlFor="dateOfBirth" required>
                <Input id="dateOfBirth" type="date" value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} max={new Date().toISOString().slice(0, 10)} required />
              </Field>
              <Field label="Blood group" htmlFor="bloodGroup">
                <Select id="bloodGroup" value={form.bloodGroup} onChange={(e) => set("bloodGroup", e.target.value)}>
                  <option value="">Unknown / prefer not to say</option>
                  {BLOOD_GROUPS.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Preferred centre" htmlFor="branchId" required>
                <Select id="branchId" value={form.branchId} onChange={(e) => set("branchId", e.target.value)} required>
                  <option value="" disabled>Select a centre</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Address" htmlFor="address" className="sm:col-span-2">
                <Textarea id="address" value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="House, road, area, city (optional)" rows={2} />
              </Field>
              <Field label="Password" htmlFor="password" required hint="At least 8 characters with a letter and a number.">
                <Input id="password" type="password" value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" required minLength={8} />
              </Field>
              <Field label="Confirm password" htmlFor="confirmPassword" required>
                <Input id="confirmPassword" type="password" value={form.confirmPassword} onChange={(e) => set("confirmPassword", e.target.value)} autoComplete="new-password" required minLength={8} />
              </Field>
            </div>
            <Button type="submit" size="lg" loading={submitting} className="w-full">
              Create my patient account <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="text-center text-xs text-slate-500">
              By creating an account you agree that this demo stores fictional health information for evaluation purposes only.
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
