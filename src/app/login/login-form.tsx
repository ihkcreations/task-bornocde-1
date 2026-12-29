"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Eye, EyeOff, HeartPulse, KeyRound, Lock, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { apiFetch, errorMessage } from "@/lib/client";
import { Alert, Button, Field, Input } from "@/components/ui";

const DEMO_PASSWORD = "Demo@1234";

const DEMO_ACCOUNTS = [
  { label: "Administrator", email: "admin@mediflow.test", hint: "Dashboard, finance, audit" },
  { label: "Receptionist", email: "reception.uttara@mediflow.test", hint: "Booking, queue, billing" },
  { label: "Doctor", email: "doctor.medicine@mediflow.test", hint: "Own queue & consultations" },
  { label: "Lab Technician", email: "lab.uttara@mediflow.test", hint: "Samples & results" },
  { label: "Pathologist", email: "path.uttara@mediflow.test", hint: "Verify & release reports" },
  { label: "Patient", email: "patient@mediflow.test", hint: "Book, track queue, reports" },
];

export function LoginForm({ initialEmail }: { initialEmail: string }) {
  const matched = DEMO_ACCOUNTS.find((a) => a.email === initialEmail);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState(matched ? DEMO_PASSWORD : "");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [filledRole, setFilledRole] = useState<string | null>(matched?.label ?? null);

  function fillDemo(account: (typeof DEMO_ACCOUNTS)[number]) {
    setEmail(account.email);
    setPassword(DEMO_PASSWORD);
    setFilledRole(account.label);
    setError(null);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await apiFetch<{ redirectTo: string }>("/api/auth/login", {
        method: "POST",
        body: { email, password },
      });
      // Full navigation guarantees the server renders with the new session
      // cookie and avoids any stale client router cache from the login page.
      window.location.assign(result.redirectTo);
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[1fr_1.05fr]">
      {/* Form column */}
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <HeartPulse className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-lg font-semibold tracking-tight text-slate-900">MediFlow</span>
          </Link>
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-4 w-4" /> Back to home
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Welcome back</h1>
          <p className="mt-2 text-sm text-slate-500">Sign in to your workspace. Access is scoped to your role and branch.</p>

          {filledRole && (
            <Alert tone="green" icon={Sparkles} className="mt-5">
              Demo credentials for <span className="font-semibold">{filledRole}</span> are filled in — press <span className="font-semibold">Sign in</span> to continue.
            </Alert>
          )}
          {error && (
            <Alert tone="red" className="mt-5" title="Could not sign in">
              {error}
            </Alert>
          )}

          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
            <Field label="Email address" htmlFor="email" required>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@mediflow.test" className="pl-9" />
              </div>
            </Field>
            <Field label="Password" htmlFor="password" required>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" className="pl-9 pr-10" />
                <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600" aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            <Button type="submit" size="lg" loading={submitting} className="w-full">
              Sign in <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            New patient?{" "}
            <Link href="/register" className="font-medium text-brand-700 hover:text-brand-800 hover:underline">
              Create a patient portal account
            </Link>
          </p>
        </div>

        <p className="text-center text-xs text-slate-400 lg:text-left">Fictional demo data only · MediFlow technical assessment</p>
      </div>

      {/* Demo panel */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-brand-800 via-brand-900 to-slate-950 px-10 py-10 text-white lg:flex lg:flex-col lg:justify-center">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand-500/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-emerald-400/10 blur-3xl" aria-hidden="true" />
        <div className="relative mx-auto w-full max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-50 ring-1 ring-inset ring-white/15">
            <KeyRound className="h-3.5 w-3.5" /> Demo accounts
          </span>
          <h2 className="mt-4 text-2xl font-semibold tracking-tight">Explore every role in the clinic.</h2>
          <p className="mt-2 text-sm leading-relaxed text-brand-100/80">
            Pick an account to fill the form. Every demo user shares the password{" "}
            <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-white">{DEMO_PASSWORD}</code>.
          </p>

          <ul className="mt-6 space-y-2">
            {DEMO_ACCOUNTS.map((account) => {
              const active = email === account.email;
              return (
                <li key={account.email}>
                  <button
                    type="button"
                    onClick={() => fillDemo(account)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition ${
                      active ? "border-white/40 bg-white/15" : "border-white/10 bg-white/[0.06] hover:border-white/25 hover:bg-white/10"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-white">{account.label}</span>
                      <span className="block truncate font-mono text-xs text-brand-100/75">{account.email}</span>
                    </span>
                    <span className="shrink-0 text-right text-[11px] text-brand-100/70">{active ? "Selected" : account.hint}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-6 flex items-start gap-2.5 rounded-xl bg-white/[0.06] p-3.5 text-xs leading-relaxed text-brand-100/80 ring-1 ring-inset ring-white/10">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <p>Other branch accounts (Dhanmondi, Banani) use the same pattern — see the README. Demo data resets cleanly with <code className="font-mono">npm run db:seed</code>.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
