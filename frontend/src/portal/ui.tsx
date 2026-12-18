import React, { useEffect } from "react";
import { X } from "lucide-react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export const fmtDate = (s?: string | null) =>
  s ? new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
export const fmtDateTime = (s?: string | null) =>
  s ? new Date(s).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
export const fmtINR = (n?: number | null) =>
  n === null || n === undefined ? "—" : `₹${Math.round(n).toLocaleString("en-IN")}`;
export const fmtPct = (n?: number | null) => (n === null || n === undefined ? "—" : `${n}%`);

export function relHours(iso: string) {
  const h = (Date.parse(iso) - Date.now()) / 3600000;
  if (Math.abs(h) < 1) return h >= 0 ? "within the hour" : "just now";
  const a = Math.abs(h);
  const txt = a < 48 ? `${Math.round(a)} h` : `${Math.round(a / 24)} d`;
  return h >= 0 ? `in ${txt}` : `${txt} ago`;
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#1E40AF]">{eyebrow}</div>}
        <h1 className="font-display text-[22px] font-semibold leading-tight tracking-[-0.015em] text-ink">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-[13.5px] leading-relaxed text-ink-secondary">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, subtitle, actions, children, className, pad = true }: { title?: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx("rounded-2xl border border-[#E8ECF3] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.03),0_8px_24px_-12px_rgba(16,24,40,0.08)]", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F0F2F6] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-ink-secondary">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={pad ? "p-5" : ""}>{children}</div>
    </section>
  );
}

const TONE_CHIP = {
  default: "bg-[#EFF3FA] text-[#1E40AF]",
  good: "bg-gradient-to-br from-emerald-50 to-teal-50 text-emerald-700",
  warn: "bg-gradient-to-br from-amber-50 to-orange-50 text-amber-700",
  bad: "bg-gradient-to-br from-rose-50 to-red-50 text-rose-700",
};
export function Stat({
  label,
  value,
  hint,
  tone = "default",
  icon: Icon,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "good" | "warn" | "bad";
  icon?: React.FC<{ className?: string }>;
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cx(
        "flex w-full items-start gap-3.5 rounded-2xl border border-[#E8ECF3] bg-white px-4 py-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.03),0_8px_24px_-12px_rgba(16,24,40,0.08)]",
        onClick && "transition hover:-translate-y-px hover:border-[#C7D4EE] hover:shadow-[0_12px_28px_-12px_rgba(30,64,175,0.25)]"
      )}
    >
      {Icon && (
        <span className={cx("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", TONE_CHIP[tone])}>
          <Icon className="h-5 w-5" />
        </span>
      )}
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-ink-secondary">{label}</span>
        <span className="mt-1 block font-display text-[24px] font-semibold leading-none tracking-[-0.01em] tabular-nums text-ink">{value}</span>
        {hint && <span className="mt-1.5 block text-xs leading-snug text-ink-muted">{hint}</span>}
      </span>
    </Tag>
  );
}

const STATUS: Record<string, [string, string]> = {
  requested: ["Requested", "bg-amber-50 text-amber-800 ring-amber-200"],
  accepted: ["Accepted", "bg-sky-50 text-sky-800 ring-sky-200"],
  packed: ["Packed", "bg-indigo-50 text-indigo-800 ring-indigo-200"],
  dispatched: ["In transit", "bg-violet-50 text-violet-800 ring-violet-200"],
  received: ["At hospital", "bg-teal-50 text-teal-800 ring-teal-200"],
  used: ["Used — return due", "bg-orange-50 text-orange-800 ring-orange-200"],
  returned: ["Returned", "bg-slate-100 text-slate-700 ring-slate-200"],
  reconciled: ["Closed", "bg-emerald-50 text-emerald-800 ring-emerald-200"],
  cancelled: ["Cancelled", "bg-slate-100 text-slate-500 ring-slate-200"],
  issued: ["Awaiting approval", "bg-amber-50 text-amber-800 ring-amber-200"],
  approved: ["Approved", "bg-emerald-50 text-emerald-800 ring-emerald-200"],
  disputed: ["Disputed", "bg-red-50 text-red-700 ring-red-200"],
  in_stock: ["In stock", "bg-emerald-50 text-emerald-800 ring-emerald-200"],
  in_kit: ["In a kit", "bg-sky-50 text-sky-800 ring-sky-200"],
  implanted: ["Implanted", "bg-slate-100 text-slate-700 ring-slate-200"],
  quarantined: ["Quarantined", "bg-red-50 text-red-700 ring-red-200"],
  missing: ["Missing", "bg-red-50 text-red-700 ring-red-200"],
};

export function StatusBadge({ status }: { status: string }) {
  const [label, cls] = STATUS[status] || [status, "bg-slate-100 text-slate-700 ring-slate-200"];
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", cls)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {label}
    </span>
  );
}

export function Pill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "warn" | "bad" | "good" | "info" }) {
  const cls = {
    neutral: "bg-slate-100 text-slate-700",
    warn: "bg-amber-50 text-amber-800",
    bad: "bg-red-50 text-red-700",
    good: "bg-emerald-50 text-emerald-800",
    info: "bg-blue-50 text-blue-800",
  }[tone];
  return <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-medium", cls)}>{children}</span>;
}

export function Table({ head, children, empty }: { head: React.ReactNode[]; children: React.ReactNode; empty?: string }) {
  const rows = React.Children.count(children);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-[#EEF0F4] bg-[#FAFBFD] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-ink-secondary">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-4 py-2.5 font-medium first:pl-5 last:pr-5">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F0F2F6] [&>tr]:transition-colors [&>tr:hover]:bg-[#F8FAFE]">{children}</tbody>
      </table>
      {rows === 0 && <div className="px-5 py-10 text-center text-sm text-ink-muted">{empty || "Nothing here yet."}</div>}
    </div>
  );
}

export function Td({ children, className, mono }: { children: React.ReactNode; className?: string; mono?: boolean }) {
  return <td className={cx("whitespace-nowrap px-4 py-3.5 align-middle first:pl-5 last:pr-5", mono && "font-mono text-[13px]", className)}>{children}</td>;
}

export function Drawer({ open, onClose, title, subtitle, children, footer }: { open: boolean; onClose: () => void; title: React.ReactNode; subtitle?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl" role="dialog" aria-modal="true">
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <div className="font-display text-lg font-semibold text-ink">{title}</div>
            {subtitle && <div className="mt-0.5 text-sm text-ink-secondary">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-ink-secondary hover:bg-subtle" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="border-t border-line bg-surface px-6 py-3.5">{footer}</footer>}
      </aside>
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} />
      <div className={cx("relative max-h-[90vh] w-full overflow-y-auto rounded-xl bg-white shadow-2xl", wide ? "max-w-2xl" : "max-w-lg")} role="dialog" aria-modal="true">
        <header className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="font-display text-lg font-semibold text-ink">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-ink-secondary hover:bg-subtle" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="px-6 py-5">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-line bg-surface px-6 py-3.5">{footer}</footer>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-muted">{hint}</span>}
    </label>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{children}</div>;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <div className="py-16 text-center text-sm text-ink-muted">{label}</div>;
}

/** Plain SVG bar chart: values with labels, optional comparison series drawn as a light bar behind. */
export function Bars({ data, height = 160, unit = "", compare }: { data: { label: string; value: number }[]; height?: number; unit?: string; compare?: number[] }) {
  const max = Math.max(1, ...data.map((d) => d.value), ...(compare || []));
  const w = 100 / Math.max(1, data.length);
  return (
    <div>
      <svg viewBox={`0 0 100 ${height / 4}`} preserveAspectRatio="none" className="h-40 w-full">
        {data.map((d, i) => {
          const H = height / 4;
          const c = compare?.[i];
          return (
            <g key={`${i}-${d.label}`}>
              {c !== undefined && <rect x={i * w + w * 0.15} y={H - (c / max) * H} width={w * 0.7} height={(c / max) * H} fill="#E4E7EC" />}
              <rect x={i * w + w * 0.25} y={H - (d.value / max) * H} width={w * 0.5} height={(d.value / max) * H} fill="var(--color-primary)" rx={0.4}>
                <title>{`${d.label}: ${d.value}${unit}`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex text-[10px] text-ink-muted">
        {data.map((d, i) => (
          <div key={`${i}-${d.label}`} className="truncate text-center" style={{ width: `${w}%` }}>
            {d.label}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DemoNote() {
  return (
    <p className="mt-8 text-xs text-ink-muted">
      Decision-support prototype, not for clinical use. Organisations, people, prices and usage history are synthetic demo data.
    </p>
  );
}

/** Download rows as a CSV file (opens in Excel / Sheets). */
export function downloadCsv(name: string, head: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => {
    const t = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const csv = [head, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
