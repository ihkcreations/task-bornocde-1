"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  CalendarClock,
  CalendarDays,
  FlaskConical,
  HeartPulse,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  ReceiptText,
  ScrollText,
  TestTubes,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Role, SessionUser } from "@/lib/constants";
import { ROLE_SHORT_LABELS } from "@/lib/constants";
import { apiFetch, errorMessage } from "@/lib/client";
import { Badge, Button, ROLE_TONES, cn, buttonStyles } from "./ui";
import { NotificationBell } from "./notification-bell";
import { useToast } from "./toast";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}
interface NavSection {
  section: string;
  items: NavItem[];
}

function navFor(role: Role): NavSection[] {
  switch (role) {
    case "ADMIN":
      return [
        {
          section: "Operations",
          items: [
            { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
            { href: "/appointments", label: "Appointments", icon: CalendarDays },
            { href: "/queue", label: "Live Queue", icon: ListOrdered },
            { href: "/patients", label: "Patients", icon: Users },
            { href: "/lab", label: "Diagnostics", icon: FlaskConical },
            { href: "/invoices", label: "Billing & Finance", icon: ReceiptText },
          ],
        },
        {
          section: "Administration",
          items: [
            { href: "/schedules", label: "Doctors & Schedules", icon: CalendarClock },
            { href: "/admin/users", label: "Staff Accounts", icon: UserCog },
            { href: "/admin/branches", label: "Branches", icon: Building2 },
            { href: "/admin/lab-tests", label: "Lab Catalogue", icon: TestTubes },
            { href: "/admin/audit", label: "Audit Trail", icon: ScrollText },
          ],
        },
      ];
    case "RECEPTIONIST":
      return [
        {
          section: "Front desk",
          items: [
            { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
            { href: "/appointments", label: "Appointments", icon: CalendarDays },
            { href: "/queue", label: "Live Queue", icon: ListOrdered },
            { href: "/patients", label: "Patients", icon: Users },
            { href: "/lab", label: "Diagnostics", icon: FlaskConical },
            { href: "/invoices", label: "Billing & Finance", icon: ReceiptText },
          ],
        },
      ];
    case "DOCTOR":
      return [
        {
          section: "My clinic",
          items: [
            { href: "/dashboard", label: "My Day", icon: LayoutDashboard },
            { href: "/queue", label: "My Queue", icon: ListOrdered },
            { href: "/appointments", label: "My Appointments", icon: CalendarDays },
            { href: "/patients", label: "Patients", icon: Users },
            { href: "/lab", label: "Referred Tests", icon: FlaskConical },
            { href: "/schedules", label: "My Schedule", icon: CalendarClock },
          ],
        },
      ];
    case "LAB_TECHNICIAN":
      return [{ section: "Laboratory", items: [{ href: "/lab", label: "Lab Worklist", icon: FlaskConical }] }];
    case "PATHOLOGIST":
      return [{ section: "Laboratory", items: [{ href: "/lab", label: "Review & Reports", icon: FlaskConical }] }];
    default:
      return [];
  }
}

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/dashboard" || href === "/lab") {
    // /lab stays active on /lab/[id]
    return pathname === href || pathname.startsWith(`${href}/`);
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

function SidebarContent({ user, pathname, onLogout, loggingOut }: { user: SessionUser; pathname: string; onLogout: () => void; loggingOut: boolean }) {
  const sections = navFor(user.role);
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-slate-200/80 px-5">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
            <HeartPulse className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>
            <span className="block text-base font-semibold leading-tight tracking-tight text-slate-900">MediFlow</span>
            <span className="block text-[11px] font-medium text-slate-400">Clinic operations</span>
          </span>
        </Link>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4" aria-label="Main navigation">
        {sections.map((section) => (
          <div key={section.section}>
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{section.section}</p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActivePath(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
                        active ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                      )}
                      aria-current={active ? "page" : undefined}
                    >
                      <item.icon className={cn("h-4 w-4 shrink-0", active ? "text-brand-600" : "text-slate-400")} aria-hidden="true" />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200/80 p-3">
        <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600/10 text-sm font-semibold text-brand-800">
            {user.fullName.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{user.fullName}</p>
            <p className="truncate text-xs text-slate-500">{ROLE_SHORT_LABELS[user.role]}{user.branchName ? ` · ${user.branchName.replace("MediFlow ", "")}` : ""}</p>
          </div>
          <button type="button" onClick={onLogout} disabled={loggingOut} className="rounded-lg p-2 text-slate-400 transition hover:bg-white hover:text-rose-600" aria-label="Sign out" title="Sign out">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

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

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200/80 bg-white lg:block">
        <SidebarContent user={user} pathname={pathname} onLogout={handleLogout} loggingOut={loggingOut} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] animate-fade-in flex-col bg-white shadow-2xl">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 z-10 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            <SidebarContent user={user} pathname={pathname} onLogout={handleLogout} loggingOut={loggingOut} />
          </div>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setMobileOpen(true)} className="-ml-1 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <span className="hidden items-center gap-2 text-sm text-slate-500 sm:inline-flex">
              <Building2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
              {user.branchName ?? "All branches · Head office"}
            </span>
            <span className="flex items-center gap-1.5 text-sm text-slate-500 sm:hidden">
              <HeartPulse className="h-4 w-4 text-brand-600" aria-hidden="true" /> MediFlow
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <NotificationBell />
            <div className="hidden items-center gap-2 sm:flex">
              <Badge tone={ROLE_TONES[user.role]}>{ROLE_SHORT_LABELS[user.role]}</Badge>
              <span className="max-w-[10rem] truncate text-sm font-medium text-slate-700">{user.fullName}</span>
            </div>
            <Button variant="ghost" size="icon" onClick={handleLogout} loading={loggingOut} aria-label="Sign out" title="Sign out">
              {!loggingOut && <LogOut className="h-4 w-4" />}
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}

export { buttonStyles };
