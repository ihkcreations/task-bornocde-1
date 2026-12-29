"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, FileCheck2, HeartPulse, LayoutDashboard, LogOut, ReceiptText } from "lucide-react";
import type { SessionUser } from "@/lib/constants";
import { apiFetch, errorMessage } from "@/lib/client";
import { Button, cn } from "./ui";
import { NotificationBell } from "./notification-bell";
import { useToast } from "./toast";

const LINKS = [
  { href: "/portal", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/portal/appointments", label: "Appointments", icon: CalendarDays, exact: false },
  { href: "/portal/reports", label: "Reports", icon: FileCheck2, exact: false },
  { href: "/portal/invoices", label: "Invoices", icon: ReceiptText, exact: false },
];

export function PortalShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch (error) {
      toast.error(errorMessage(error));
      setLoggingOut(false);
    }
  }

  function active(href: string, exact: boolean) {
    return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/portal" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <HeartPulse className="h-5 w-5" aria-hidden="true" />
            </span>
            <span>
              <span className="block text-base font-semibold leading-tight tracking-tight text-slate-900">MediFlow</span>
              <span className="block text-[11px] font-medium text-slate-400">Patient portal</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 whitespace-nowrap lg:flex" aria-label="Portal navigation">
            {LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition",
                  active(link.href, link.exact) ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                )}
                aria-current={active(link.href, link.exact) ? "page" : undefined}
              >
                <link.icon className="h-4 w-4" aria-hidden="true" />
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <NotificationBell />
            <div className="hidden text-right sm:block xl:min-w-[8rem]">
              <p className="max-w-[10rem] truncate text-sm font-medium text-slate-800">{user.fullName}</p>
              <p className="text-[11px] text-slate-400">Patient</p>
            </div>
            <Button variant="ghost" size="icon" onClick={handleLogout} loading={loggingOut} aria-label="Sign out" title="Sign out">
              {!loggingOut && <LogOut className="h-4 w-4" />}
            </Button>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3 py-2 lg:hidden" aria-label="Portal navigation mobile">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium",
                active(link.href, link.exact) ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              <link.icon className="h-3.5 w-3.5" aria-hidden="true" />
              {link.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:py-8">{children}</main>
    </div>
  );
}
