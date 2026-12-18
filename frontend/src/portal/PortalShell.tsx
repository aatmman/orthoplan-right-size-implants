import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  Map as MapIcon,
  BarChart3,
  Box,
  Boxes,
  ChevronDown,
  CornerDownLeft,
  Plus,
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScanLine,
  Search,
  Settings,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import { ROLE_LABEL, useApi, useSession, type Role } from "./session";
import { navigate } from "./router";
import { cx } from "./ui";

export interface NavItem {
  path: string;
  label: string;
  icon: React.FC<{ className?: string }>;
}

export function navFor(role: Role): NavItem[] {
  const home = { path: "/app", label: "Overview", icon: LayoutDashboard };
  const kits = { path: "/app/kits", label: role === "distributor_ops" ? "Kit orders" : "Kits", icon: ClipboardList };
  const analytics = { path: "/app/analytics", label: "Analytics", icon: BarChart3 };
  switch (role) {
    case "surgeon":
      return [home, { path: "/app/patients", label: "Patients", icon: UserRound }, { path: "/app/plan", label: "3D templating", icon: Box }, kits, { path: "/app/implants", label: "Implant register", icon: ScanLine }, analytics];
    case "hospital_ops":
      return [home, { path: "/app/patients", label: "Patients", icon: UserRound }, kits, { path: "/app/invoices", label: "Invoices", icon: FileText }, { path: "/app/implants", label: "Implant register", icon: ScanLine }, analytics];
    case "distributor_ops":
      return [home, kits, { path: "/app/demand", label: "Demand & forecast", icon: MapIcon }, { path: "/app/inventory", label: "Inventory", icon: Boxes }, { path: "/app/invoices", label: "Invoices", icon: FileText }, { path: "/app/trace", label: "Lot trace", icon: Search }, analytics];
    case "manufacturer_ops":
      return [home, { path: "/app/demand", label: "Demand & build plan", icon: MapIcon }, analytics, { path: "/app/inventory", label: "Field inventory", icon: Boxes }, { path: "/app/trace", label: "Traceability & recalls", icon: ShieldAlert }, kits, { path: "/app/implants", label: "Implant register", icon: ScanLine }];
  }
}

function Logo({ compact }: { compact?: boolean }) {
  return (
    <a href="#/" className="flex items-center gap-2.5" title="OrthoPlan home">
      <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#1E40AF] text-white shadow-[0_4px_14px_-4px_rgba(30,64,175,0.55)]">
        <svg viewBox="0 0 32 32" className="h-4 w-4" fill="none" aria-hidden="true">
          <path d="M11.2 5.6a11 11 0 0 0 0 20.8" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="20.6" cy="16" r="5.2" stroke="currentColor" strokeWidth="2.8" />
        </svg>
      </div>
      {!compact && <span className="font-display text-[15px] font-semibold tracking-tight text-ink">OrthoPlan</span>}
    </a>
  );
}

function UserMenu() {
  const { user, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", on);
    return () => document.removeEventListener("mousedown", on);
  }, []);
  if (!user) return null;
  const initials = user.name.replace(/^Dr\.\s*/, "").split(" ").map((p) => p[0]).slice(0, 2).join("");
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} title={`${user.name} · ${user.org_name}`} className="flex items-center gap-1 rounded-full p-0.5 pr-1.5 hover:bg-[#F1F4F9]">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EFF3FA] text-[11px] font-semibold text-[#1E40AF] ring-1 ring-[#D6E0F0]">{initials}</span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
      </button>
      {open && (
        <div className="absolute right-0 z-[60] mt-2 w-64 overflow-hidden rounded-xl border border-[#E3E8F1] bg-white shadow-[0_16px_40px_-12px_rgba(16,24,40,0.25)]">
          <div className="border-b border-line px-4 py-3">
            <div className="text-sm font-medium text-ink">{user.name}</div>
            <div className="truncate text-xs text-ink-secondary">{user.email}</div>
            <div className="mt-1 text-xs text-ink-muted">
              {ROLE_LABEL[user.role]} · {user.org_name}
            </div>
          </div>
          <button type="button" onClick={() => (setOpen(false), navigate("/app/settings"))} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-ink hover:bg-subtle">
            <UserRound className="h-4 w-4 text-ink-secondary" /> Account settings
          </button>
          <button type="button" onClick={signOut} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-ink hover:bg-subtle">
            <LogOut className="h-4 w-4 text-ink-secondary" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

const ACTION_STATUSES: Record<Role, string> = {
  surgeon: "received",
  hospital_ops: "dispatched,received,used",
  distributor_ops: "requested,accepted,packed,returned",
  manufacturer_ops: "",
};

function ActionBell({ role }: { role: Role }) {
  const st = ACTION_STATUSES[role];
  const { data } = useApi<{ kits: { id: string }[] }>(st ? `/kits?status=${st}` : null);
  const n = data?.kits.length || 0;
  if (!st) return null;
  return (
    <a href="#/app/kits" className="relative flex h-8 w-8 items-center justify-center rounded-lg text-ink-secondary hover:bg-[#F1F4F9] hover:text-ink" title={n ? `${n} kit(s) waiting on you` : "Nothing waiting on you"}>
      <Bell className="h-[18px] w-[18px]" />
      {n > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F43F5E] px-1 text-[10px] font-semibold text-white ring-2 ring-white">{n}</span>}
    </a>
  );
}

function CommandPalette({ items, open, onClose }: { items: { label: string; hint: string; icon: React.FC<{ className?: string }>; run: () => void }[]; open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setQ("");
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);
  if (!open) return null;
  const list = items.filter((i) => (i.label + " " + i.hint).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40);
  const go = (i: number) => {
    const it = list[i];
    if (!it) return;
    onClose();
    it.run();
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-900/20 px-4 pt-[12vh] backdrop-blur-[3px]" onMouseDown={onClose}>
      <div className="w-full max-w-[560px] overflow-hidden rounded-2xl border border-[#E3E8F1] bg-white shadow-[0_24px_64px_-16px_rgba(16,24,40,0.35)]" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2.5 border-b border-[#EEF1F6] px-4">
          <Search className="h-4 w-4 text-ink-muted" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => (setQ(e.target.value), setIdx(0))}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), setIdx((i) => Math.min(list.length - 1, i + 1)));
              else if (e.key === "ArrowUp") (e.preventDefault(), setIdx((i) => Math.max(0, i - 1)));
              else if (e.key === "Enter") go(idx);
              else if (e.key === "Escape") onClose();
            }}
            placeholder="Jump to a page or action…"
            className="h-12 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-muted"
          />
          <kbd className="rounded-md border border-[#E3E8F1] bg-[#F7F9FC] px-1.5 py-0.5 font-mono text-[10.5px] text-ink-muted">Esc</kbd>
        </div>
        <div className="max-h-[52vh] overflow-y-auto p-1.5">
          {list.length === 0 && <div className="px-3 py-8 text-center text-[13px] text-ink-muted">No matches</div>}
          {list.map((it, i) => (
            <button
              key={it.label}
              type="button"
              onMouseEnter={() => setIdx(i)}
              onClick={() => go(i)}
              className={cx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", i === idx ? "bg-[#EFF3FA]" : "hover:bg-[#F7F9FC]")}
            >
              <span className={cx("flex h-8 w-8 items-center justify-center rounded-lg", i === idx ? "bg-white text-[#1E40AF] shadow-sm" : "bg-[#F1F4F9] text-ink-secondary")}>
                <it.icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium text-ink">{it.label}</span>
                <span className="block truncate text-[12px] text-ink-muted">{it.hint}</span>
              </span>
              {i === idx && <CornerDownLeft className="h-3.5 w-3.5 text-ink-muted" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const RAIL_KEY = "rsk_rail_expanded";

export function PortalShell({ path, children, flush }: { path: string; children: React.ReactNode; flush?: boolean }) {
  const { user } = useSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Rail is icon-only by default so the work area gets the width; the choice is remembered.
  const [expanded, setExpanded] = useState(() => localStorage.getItem(RAIL_KEY) === "1");
  const toggle = () => setExpanded((e) => (localStorage.setItem(RAIL_KEY, e ? "0" : "1"), !e));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { signOut } = useSession();
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  // Records to jump to, loaded only while the palette is open.
  const hospital = user?.org_type === "hospital";
  const { data: paletteCases } = useApi<{ cases: { id: string; patient_ref: string; procedure?: string | null; anatomy?: string }[] }>(paletteOpen && hospital ? "/patients" : null, [paletteOpen]);
  const { data: paletteKits } = useApi<{ kits: { id: string; patient_ref: string; hospital_name?: string; status: string }[] }>(paletteOpen ? "/kits" : null, [paletteOpen]);
  if (!user) return null;
  const items = navFor(user.role);
  const isActive = (p: string) => (p === "/app" ? path === "/app" || path === "/app/" : path.startsWith(p));
  const current = items.find((i) => isActive(i.path));
  const pageTitle = path.startsWith("/app/settings") ? "Settings" : current?.label;
  const commands = [
    ...(user.role === "surgeon" ? [{ label: "New patient case", hint: "History → AI review → X-rays → 3D plan", icon: Plus, run: () => navigate("/app/patients", { new: "1" }) }] : []),
    ...items.map((it) => ({ label: it.label, hint: `Go to ${it.label.toLowerCase()}`, icon: it.icon, run: () => navigate(it.path) })),
    { label: "Account settings", hint: "Profile and password", icon: Settings, run: () => navigate("/app/settings") },
    { label: "Sign out", hint: user.email, icon: LogOut, run: signOut },
    ...(paletteCases?.cases || []).map((c) => ({ label: `${c.patient_ref} · ${c.id}`, hint: `Patient case${c.procedure ? ` · ${c.procedure}` : ""}`, icon: UserRound, run: () => navigate("/app/patients", { id: c.id }) })),
    ...(paletteKits?.kits || []).slice(0, 200).map((k) => ({ label: `${k.id} · ${k.patient_ref}`, hint: `Kit · ${k.status.replace(/_/g, " ")}${k.hospital_name ? ` · ${k.hospital_name}` : ""}`, icon: ClipboardList, run: () => navigate("/app/kits", { id: k.id }) })),
  ];
  const searchBtn = (
    <button
      type="button"
      onClick={() => setPaletteOpen(true)}
      className="hidden h-8 w-[260px] items-center gap-2 rounded-lg border border-[#E3E8F1] bg-[#F7F9FC] px-2.5 text-[12.5px] text-ink-muted transition-colors hover:border-[#C7D4EE] hover:bg-white md:flex"
    >
      <Search className="h-3.5 w-3.5" />
      <span className="flex-1 text-left">Search or jump to…</span>
      <kbd className="rounded border border-[#E3E8F1] bg-white px-1 font-mono text-[10px]">⌘K</kbd>
    </button>
  );

  const link = (it: NavItem, wide: boolean) => {
    const active = isActive(it.path);
    return (
      <a
        key={it.path}
        href={`#${it.path}`}
        onClick={() => setMobileOpen(false)}
        title={wide ? undefined : it.label}
        className={cx(
          "group relative flex h-10 items-center rounded-xl text-[13px] font-medium transition-all",
          wide ? "gap-3 px-3" : "justify-center",
          active ? "bg-white text-[#1E40AF] shadow-[0_1px_2px_rgba(16,24,40,0.06),0_0_0_1px_rgba(30,64,175,0.10)]" : "text-ink-secondary hover:bg-white/70 hover:text-ink"
        )}
      >
        {active && <span className="absolute -left-2 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[#1E40AF]" />}
        <it.icon className={cx("h-[18px] w-[18px] shrink-0", active ? "text-[#1E40AF]" : "text-[#8A94A6] group-hover:text-ink-secondary")} />
        {wide && <span className="truncate">{it.label}</span>}
        {!wide && (
          <span className="pointer-events-none absolute left-full z-50 ml-3 hidden whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs font-medium text-white shadow-lg group-hover:block">{it.label}</span>
        )}
      </a>
    );
  };

  const rail = (wide: boolean) => (
    <div className="flex h-full flex-col py-3">
      <div className={cx("flex h-9 items-center", wide ? "px-4" : "justify-center")}>
        <Logo compact={!wide} />
      </div>
      <nav className="mt-5 flex flex-col gap-1 px-2.5">{items.map((it) => link(it, wide))}</nav>
      <div className="mt-auto flex flex-col gap-1 px-2.5">
        {link({ path: "/app/settings", label: "Settings", icon: Settings }, wide)}
        <button
          type="button"
          onClick={toggle}
          title={wide ? "Collapse sidebar" : "Expand sidebar"}
          className={cx("hidden h-9 items-center rounded-xl text-[12.5px] text-ink-muted hover:bg-white/70 hover:text-ink lg:flex", wide ? "gap-3 px-3" : "justify-center")}
        >
          {wide ? <PanelLeftClose className="h-[18px] w-[18px]" /> : <PanelLeftOpen className="h-[18px] w-[18px]" />}
          {wide && "Collapse"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-[#F5F7FB] text-ink">
      <aside className={cx("hidden shrink-0 border-r border-[#E8ECF3] bg-[#F5F7FB] transition-[width] duration-200 lg:block", expanded ? "w-[208px]" : "w-[64px]")}>{rail(expanded)}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} />
          <aside className="relative h-full w-[232px] border-r border-[#E8ECF3] bg-[#F5F7FB]">{rail(true)}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative z-40 flex h-[52px] shrink-0 items-center gap-3 border-b border-[#E8ECF3] bg-white/80 px-3 backdrop-blur-xl sm:px-5">
          <button type="button" className="rounded-md p-1.5 text-ink-secondary hover:bg-subtle lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          {flush ? (
            // Pages like Planning render their own controls (step tabs) into this slot, so there is only one bar.
            <div id="shell-header-slot" className="flex min-w-0 flex-1 items-center" />
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">
              <span className="hidden truncate text-ink-muted sm:inline">{user.org_name}</span>
              <span className="hidden text-[#C5CBD6] sm:inline">/</span>
              <span className="truncate font-semibold text-ink">{pageTitle}</span>
              <span className="ml-2 hidden items-center gap-1 rounded-full border border-[#E3E8F1] bg-white px-2 py-0.5 text-[11px] font-medium text-ink-secondary lg:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1E40AF]" />
                {ROLE_LABEL[user.role]} workspace
              </span>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-1.5">
            {!flush && searchBtn}
            {flush && (
              <button type="button" onClick={() => setPaletteOpen(true)} title="Search (⌘K)" className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-secondary hover:bg-[#F1F4F9] hover:text-ink">
                <Search className="h-[17px] w-[17px]" />
              </button>
            )}
            <span className="mx-1 hidden h-5 w-px bg-[#E8ECF3] md:block" />
            <ActionBell role={user.role} />
            <UserMenu />
          </div>
        </header>
        <CommandPalette items={commands} open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        <main className={cx("relative min-h-0 flex-1 overflow-y-auto", !flush && "px-4 py-6 sm:px-7")}>
          {!flush && <div className="pointer-events-none absolute inset-x-0 top-0 h-[220px] bg-[radial-gradient(60%_100%_at_20%_0%,rgba(30,64,175,0.07),transparent_70%),radial-gradient(40%_80%_at_85%_0%,rgba(30,64,175,0.035),transparent_70%)]" />}
          {flush ? children : <div className="relative mx-auto max-w-[1360px]">{children}</div>}
        </main>
      </div>
    </div>
  );
}
