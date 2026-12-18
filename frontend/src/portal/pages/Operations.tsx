import React, { useMemo, useState } from "react";
import { Download, Search, ShieldAlert } from "lucide-react";
import { useApi, useSession } from "../session";
import { navigate } from "../router";
import { cx, DemoNote, downloadCsv, ErrorNote, Field, fmtDate, fmtDateTime, fmtINR, Loading, Modal, PageHeader, Panel, Pill, Stat, StatusBadge, Table, Td } from "../ui";
import { SIZE_COUNT, sizeNo } from "../../utils/sizes";

// ---------------------------------------------------------------- inventory
interface Unit {
  id: string;
  size_id: number;
  lot: string;
  serial: string;
  expiry: string;
  status: string;
  reprocess_count: number;
  owner_name: string;
  location_name: string;
  idle_days: number;
  days_to_expiry: number;
  at_reprocess_limit: boolean;
}

export function InventoryPage() {
  const { user, api } = useSession();
  const { data, reload } = useApi<{ units: Unit[]; reprocess_limit: number }>("/inventory");
  const [view, setView] = useState<"sizes" | "units">("sizes");
  const [flag, setFlag] = useState<"all" | "attention">("all");
  const [q, setQ] = useState("");
  const [size, setSize] = useState(0);
  const [retiring, setRetiring] = useState<Unit | null>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  if (!data) return <Loading />;
  const canRetire = user!.role === "distributor_ops" || user!.role === "manufacturer_ops";
  const retire = async () => {
    setErr(null);
    try {
      await api(`/inventory/${retiring!.id}/retire`, { reason });
      setRetiring(null);
      setReason("");
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const units = data.units;
  const isMfr = user!.role === "manufacturer_ops";
  const attention = (u: Unit) => u.status === "in_stock" && (u.at_reprocess_limit || u.days_to_expiry <= 90 || u.idle_days >= 45);
  const bySize = Array.from({ length: SIZE_COUNT }, (_, i) => {
    const s = units.filter((u) => u.size_id === i + 1);
    return {
      size: i + 1,
      stock: s.filter((u) => u.status === "in_stock").length,
      kit: s.filter((u) => u.status === "in_kit").length,
      quarantined: s.filter((u) => u.status === "quarantined").length,
      flagged: s.filter(attention).length,
    };
  });
  const t = q.trim().toLowerCase();
  const list = units.filter((u) => (flag !== "attention" || attention(u)) && (!size || u.size_id === size) && (!t || [u.serial, u.lot, u.location_name].some((v) => v.toLowerCase().includes(t))));
  const why = (u: Unit) => [u.at_reprocess_limit && `reprocessed ${u.reprocess_count}×`, u.days_to_expiry <= 90 && (u.days_to_expiry < 0 ? "expired" : `expires in ${u.days_to_expiry} d`), u.idle_days >= 45 && `idle ${u.idle_days} d`].filter(Boolean).join(" · ");

  return (
    <>
      <PageHeader
        title={isMfr ? "Field inventory" : "Inventory"}
        subtitle={
          isMfr
            ? "Every unit you own that sits with a distributor or in a kit, by size."
            : "Your consigned stock. Packing picks the earliest-expiring, least-reprocessed usable unit automatically."
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Units on hand"
          value={units.filter((u) => ["in_stock", "in_kit", "quarantined"].includes(u.status)).length}
          hint={`in stock, in kits or quarantined · ${units.filter((u) => u.status === "implanted").length} implanted, ${units.filter((u) => u.status === "missing").length} missing`}
        />
        <Stat label="In stock" value={units.filter((u) => u.status === "in_stock").length} />
        <Stat label={`At reprocess limit (≥ ${data.reprocess_limit})`} value={units.filter((u) => u.status === "in_stock" && u.at_reprocess_limit).length} tone="bad" />
        <Stat label="Idle 45+ days" value={units.filter((u) => u.status === "in_stock" && u.idle_days >= 45).length} hint="capital tied up — candidates to move" tone="warn" />
      </div>
      <Panel
        pad={false}
        title={
          <div className="flex gap-1">
            {(["sizes", "units"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)} className={cx("rounded-md px-3 py-1 text-sm font-medium", view === v ? "bg-subtle text-ink" : "text-ink-secondary")}>
                {v === "sizes" ? "By size" : "Units"}
              </button>
            ))}
          </div>
        }
        actions={
          view === "units" ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input className="input !py-1.5 !pl-9 !text-sm" placeholder="Serial, lot, location…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <select className="input !w-auto !py-1.5 !text-sm" value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Size">
                <option value={0}>All sizes</option>
                {Array.from({ length: SIZE_COUNT }, (_, i) => (
                  <option key={i} value={i + 1}>
                    Size {sizeNo(i + 1)}
                  </option>
                ))}
              </select>
              <select className="input !w-auto !py-1.5 !text-sm" value={flag} onChange={(e) => setFlag(e.target.value as "all" | "attention")}>
                <option value="all">All units</option>
                <option value="attention">Needs attention</option>
              </select>
              <button className="btn btn-secondary btn-sm" onClick={() => downloadCsv("inventory.csv", ["serial", "size", "lot", "status", "location", "expiry", "reprocessed", "idle_days"], list.map((u) => [u.serial, sizeNo(u.size_id), u.lot, u.status, u.location_name, u.expiry, u.reprocess_count, u.idle_days]))}>
                <Download className="h-4 w-4" /> CSV
              </button>
            </div>
          ) : (
            <button className="btn btn-secondary btn-sm" onClick={() => downloadCsv("inventory_by_size.csv", ["size", "in_stock", "in_kits", "quarantined", "needs_attention"], bySize.map((r) => [sizeNo(r.size), r.stock, r.kit, r.quarantined, r.flagged]))}>
              <Download className="h-4 w-4" /> CSV
            </button>
          )
        }
      >
        {view === "sizes" ? (
          <Table head={["Size", "In stock", "In kits", "Quarantined", "Needs attention", ""]}>
            {bySize.map((r) => (
              <tr key={r.size}>
                <Td mono>
                  <button className="text-primary hover:underline" onClick={() => (setSize(r.size), setView("units"))} title="Show these units">
                    {sizeNo(r.size)}
                  </button>
                </Td>
                <Td>
                  <span className={cx("tabular-nums", r.stock <= 1 && "font-semibold text-danger")}>{r.stock}</span>
                  {r.stock <= 1 && <span className="ml-2 text-xs text-danger">low</span>}
                </Td>
                <Td className="tabular-nums">{r.kit}</Td>
                <Td className="tabular-nums">{r.quarantined || "—"}</Td>
                <Td className="tabular-nums">{r.flagged ? <Pill tone="warn">{r.flagged}</Pill> : "—"}</Td>
                <Td>
                  <div className="h-1.5 w-40 overflow-hidden rounded-full bg-subtle">
                    <div className="h-full bg-primary" style={{ width: `${Math.min(100, (r.stock / 8) * 100)}%` }} />
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Table head={["Serial", "Size", "Lot", "Status", "Location", "Expiry", "Reprocessed", "Idle", ""]} empty="No units match.">
            {list.slice(0, 400).map((u) => (
              <tr key={u.id}>
                <Td mono>{u.serial}</Td>
                <Td mono>{sizeNo(u.size_id)}</Td>
                <Td mono>{u.lot}</Td>
                <Td>
                  <StatusBadge status={u.status} />
                </Td>
                <Td>{u.location_name}</Td>
                <Td className={cx(u.days_to_expiry <= 90 && "font-medium text-warning")}>{fmtDate(u.expiry)}</Td>
                <Td className={cx(u.at_reprocess_limit && "font-medium text-danger")}>{u.reprocess_count}×</Td>
                <Td className="text-ink-secondary">{u.idle_days} d</Td>
                <Td>
                  {canRetire && u.status === "in_stock" && (attention(u) ? (
                    <button className="btn btn-secondary btn-sm !py-1 text-xs" onClick={() => (setRetiring(u), setErr(null))} title={why(u)}>
                      Retire
                    </button>
                  ) : null)}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <Modal
        open={Boolean(retiring)}
        onClose={() => setRetiring(null)}
        title={`Retire unit ${retiring?.serial || ""}`}
        footer={
          <>
            <button className="btn btn-ghost btn-sm" onClick={() => setRetiring(null)}>
              Keep in stock
            </button>
            <button className="btn btn-primary btn-sm" disabled={!reason.trim()} onClick={retire}>
              Retire unit
            </button>
          </>
        }
      >
        {retiring && (
          <div className="space-y-3 text-sm">
            <p className="text-ink">
              Size {sizeNo(retiring.size_id)} · lot <span className="font-mono">{retiring.lot}</span> · {why(retiring) || "no flags"}. A retired unit is taken out of stock and can no longer be packed into a kit.
            </p>
            <Field label="Reason">
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. reached reprocess limit / packaging damaged / expired" autoFocus />
            </Field>
            <ErrorNote>{err}</ErrorNote>
          </div>
        )}
      </Modal>
      <DemoNote />
    </>
  );
}

// ---------------------------------------------------------------- invoices
interface Invoice {
  id: string;
  kit_id: string;
  status: string;
  subtotal: number;
  gst: number;
  total: number;
  created_at: string;
  hospital_name: string;
  distributor_name: string;
  patient_ref: string;
  dispute_note: string | null;
  lines: { description: string; serial: string; lot: string; qty: number; unit_price: number; amount: number }[];
}

export function InvoicesPage() {
  const { user, api } = useSession();
  const { data, reload } = useApi<{ invoices: Invoice[] }>("/invoices");
  const [open, setOpen] = useState<Invoice | null>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [st, setSt] = useState("");
  if (!data) return <Loading />;
  const all = data.invoices;
  const inv = all.filter((i) => (!st || i.status === st) && (!q.trim() || [i.id, i.kit_id, i.patient_ref, i.hospital_name, i.distributor_name].some((v) => v?.toLowerCase().includes(q.trim().toLowerCase()))));
  const canReissue = user!.role === "distributor_ops";
  const reissue = async () => {
    setErr(null);
    try {
      await api(`/invoices/${open!.id}/reissue`, { note });
      setOpen(null);
      setNote("");
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const pending = all.filter((i) => i.status === "issued");
  const canDecide = user!.role === "hospital_ops";
  const decide = async (d: "approve" | "dispute") => {
    setErr(null);
    try {
      await api(`/invoices/${open!.id}/${d}`, { note });
      setOpen(null);
      setNote("");
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <>
      <PageHeader
        title="Invoices"
        subtitle="Raised automatically from the recorded usage when a kit is reconciled — billed only for units implanted, with serial and lot on every line."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Awaiting approval" value={pending.length} tone={pending.length ? "warn" : "default"} />
        <Stat label="Value awaiting approval" value={fmtINR(pending.reduce((a, i) => a + i.total, 0))} />
        <Stat label="Disputed" value={all.filter((i) => i.status === "disputed").length} tone={all.some((i) => i.status === "disputed") ? "bad" : "default"} />
      </div>
      <Panel
        pad={false}
        title={`${inv.length} invoice${inv.length === 1 ? "" : "s"}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input className="input !py-1.5 !pl-9 !text-sm" placeholder="Invoice, kit, patient…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className="input !w-auto !py-1.5 !text-sm" value={st} onChange={(e) => setSt(e.target.value)} aria-label="Status">
              <option value="">All</option>
              <option value="issued">Awaiting approval</option>
              <option value="approved">Approved</option>
              <option value="disputed">Disputed</option>
            </select>
            <button className="btn btn-secondary btn-sm" onClick={() => downloadCsv("invoices.csv", ["invoice", "date", "kit", "patient", "hospital", "distributor", "lines", "subtotal", "gst", "total", "status"], inv.map((i) => [i.id, i.created_at.slice(0, 10), i.kit_id, i.patient_ref, i.hospital_name, i.distributor_name, i.lines.length, i.subtotal, i.gst, i.total, i.status]))}>
              <Download className="h-4 w-4" /> CSV
            </button>
          </div>
        }
      >
        <Table head={["Invoice", "Date", "Kit", "Patient", user!.role === "distributor_ops" ? "Hospital" : "Distributor", "Lines", "Total", "Status"]} empty="No invoices match.">
          {inv.map((i) => (
            <tr key={i.id} className="cursor-pointer hover:bg-subtle/60" onClick={() => setOpen(i)}>
              <Td mono>{i.id}</Td>
              <Td>{fmtDate(i.created_at)}</Td>
              <Td mono>
                <a href={`#/app/kits?id=${i.kit_id}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">
                  {i.kit_id}
                </a>
              </Td>
              <Td>{i.patient_ref}</Td>
              <Td>{user!.role === "distributor_ops" ? i.hospital_name : i.distributor_name}</Td>
              <Td className="tabular-nums">{i.lines.length}</Td>
              <Td className="tabular-nums">{fmtINR(i.total)}</Td>
              <Td>
                <StatusBadge status={i.status} />
              </Td>
            </tr>
          ))}
        </Table>
      </Panel>
      <Modal
        open={Boolean(open)}
        onClose={() => setOpen(null)}
        title={`Invoice ${open?.id || ""}`}
        wide
        footer={
          canDecide && open?.status === "issued" ? (
            <>
              <button className="btn btn-secondary btn-sm" onClick={() => decide("dispute")} disabled={!note.trim()} title={note.trim() ? "" : "Add a note to dispute"}>
                Dispute
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => decide("approve")}>
                Approve
              </button>
            </>
          ) : canReissue && open?.status === "disputed" ? (
            <button className="btn btn-primary btn-sm" onClick={reissue} disabled={!note.trim()} title={note.trim() ? "" : "Say what was corrected"}>
              Re-issue for approval
            </button>
          ) : (
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              Print
            </button>
          )
        }
      >
        {open && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 text-ink-secondary">
              <div>
                From <span className="text-ink">{open.distributor_name}</span>
              </div>
              <div>
                To <span className="text-ink">{open.hospital_name}</span>
              </div>
              <div>
                Kit <span className="font-mono text-ink">{open.kit_id}</span> · patient <span className="text-ink">{open.patient_ref}</span>
              </div>
              <div>
                Raised <span className="text-ink">{fmtDateTime(open.created_at)}</span>
              </div>
            </div>
            <table className="w-full">
              <thead className="border-b border-line text-xs text-ink-secondary">
                <tr>
                  <th className="py-2 text-left font-medium">Item</th>
                  <th className="py-2 text-left font-medium">Serial / lot</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {open.lines.map((l) => (
                  <tr key={l.serial}>
                    <td className="py-2">{l.description}</td>
                    <td className="py-2 font-mono text-[13px]">
                      {l.serial} / {l.lot}
                    </td>
                    <td className="py-2 text-right tabular-nums">{fmtINR(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="text-ink-secondary">
                <tr>
                  <td colSpan={2} className="pt-3 text-right">Subtotal</td>
                  <td className="pt-3 text-right tabular-nums">{fmtINR(open.subtotal)}</td>
                </tr>
                <tr>
                  <td colSpan={2} className="text-right">GST (demo rate 12%)</td>
                  <td className="text-right tabular-nums">{fmtINR(open.gst)}</td>
                </tr>
                <tr className="font-semibold text-ink">
                  <td colSpan={2} className="pt-1 text-right">Total</td>
                  <td className="pt-1 text-right tabular-nums">{fmtINR(open.total)}</td>
                </tr>
              </tfoot>
            </table>
            {open.dispute_note && <div className={cx("rounded-md px-3 py-2", open.status === "disputed" ? "bg-red-50 text-red-700" : "bg-subtle text-ink-secondary")}>{open.status === "disputed" ? "Dispute: " : "History: "}{open.dispute_note}</div>}
            {canDecide && open.status === "issued" && (
              <Field label="Note" hint="Required to dispute (e.g. unit not used, wrong lot).">
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            )}
            {canReissue && open.status === "disputed" && (
              <Field label="What was corrected" hint="The hospital sees this note when you re-issue.">
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. removed the unused unit, credit note raised" />
              </Field>
            )}
            <ErrorNote>{err}</ErrorNote>
            <p className="text-xs text-ink-muted">Synthetic prices and a demo GST rate. Check the current GST schedule before real use.</p>
          </div>
        )}
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------- implant register
interface Implant {
  kit_id: string;
  patient_ref: string;
  side: string;
  procedure: string;
  used_at: string;
  predicted_size: number;
  surgeon_name: string;
  hospital_name: string;
  serial: string;
  lot: string;
  size_id: number;
  sku: string;
}

export function ImplantsPage() {
  const { user } = useSession();
  const { data } = useApi<{ implants: Implant[] }>("/implants");
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.implants || []).filter((r) => !t || [r.patient_ref, r.serial, r.lot, r.kit_id, r.surgeon_name].some((v) => v.toLowerCase().includes(t)));
  }, [data, q]);
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader
        title="Implant register"
        subtitle="Which unit went into which patient: the link a recall needs and what national implant registries ask for. Built from usage recorded at surgery."
      />
      <Panel
        pad={false}
        actions={
          <div className="flex items-center gap-2">
            <div className="relative w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input className="input !py-1.5 !pl-9" placeholder="Patient, serial, lot…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => downloadCsv("implant_register.csv", ["date", "patient", "procedure", "side", "hospital", "surgeon", "sku", "serial", "lot", "predicted_size", "used_size"], rows.map((r) => [r.used_at?.slice(0, 10), r.patient_ref, r.procedure, r.side, r.hospital_name, r.surgeon_name, r.sku, r.serial, r.lot, sizeNo(r.predicted_size), sizeNo(r.size_id)]))}>
              <Download className="h-4 w-4" /> CSV
            </button>
          </div>
        }
        title={`${rows.length} implants`}
      >
        <Table head={["Date", "Patient", "Procedure", ...(user!.role === "manufacturer_ops" ? ["Hospital"] : []), "Surgeon", "Implant", "Serial", "Lot", "Predicted → used"]}>
          {rows.slice(0, 300).map((r) => (
            <tr key={r.serial}>
              <Td>{fmtDate(r.used_at)}</Td>
              <Td>{r.patient_ref}</Td>
              <Td>
                {r.procedure.replace("Primary total hip arthroplasty", "Primary THA")} · {r.side}
              </Td>
              {user!.role === "manufacturer_ops" && <Td>{r.hospital_name}</Td>}
              <Td>{r.surgeon_name}</Td>
              <Td mono>{r.sku}</Td>
              <Td mono>{r.serial}</Td>
              <Td mono>{r.lot}</Td>
              <Td mono>
                {sizeNo(r.predicted_size)} → {sizeNo(r.size_id)}{" "}
                {r.predicted_size === r.size_id ? <Pill tone="good">exact</Pill> : Math.abs(r.predicted_size - r.size_id) === 1 ? <Pill>±1</Pill> : <Pill tone="warn">miss</Pill>}
              </Td>
            </tr>
          ))}
        </Table>
      </Panel>
      <DemoNote />
    </>
  );
}

// ---------------------------------------------------------------- lot trace & recalls
interface Trace {
  lot: string;
  units: (Unit & { owner_name: string; location_name: string })[];
  implanted: { patient_ref: string; used_at: string; hospital_name: string; surgeon_name: string; serial: string }[];
}

export function TracePage() {
  const { user, api } = useSession();
  const isMfr = user!.role === "manufacturer_ops";
  const [lot, setLot] = useState("");
  const [trace, setTrace] = useState<Trace | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [recallOpen, setRecallOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [recallResult, setRecallResult] = useState<string | null>(null);
  const recalls = useApi<{ recalls: any[] }>("/recalls");

  const look = async (l = lot) => {
    setErr(null);
    setTrace(null);
    setRecallResult(null);
    try {
      setTrace(await api<Trace>(`/trace/${encodeURIComponent(l.trim())}`));
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const recall = async () => {
    setErr(null);
    try {
      const r = await api<{ id: string; units_quarantined: number; units_implanted: number }>("/recalls", { lot: trace!.lot, reason });
      setRecallOpen(false);
      setReason("");
      setRecallResult(`Recall ${r.id} recorded: ${r.units_quarantined} unit(s) quarantined; ${r.units_implanted} implanted patient(s) to notify through their hospitals.`);
      recalls.reload();
      look(trace!.lot);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <>
      <PageHeader
        title={isMfr ? "Traceability & recalls" : "Lot trace"}
        subtitle="Find every unit of a lot — in stock, in a kit, or implanted — in seconds instead of a manual paper search."
      />
      <Panel>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            look();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <Field label="Lot number">
            <input className="input w-64 font-mono" value={lot} onChange={(e) => setLot(e.target.value)} placeholder="e.g. L105B" />
          </Field>
          <button className="btn btn-primary" type="submit" disabled={!lot.trim()}>
            Trace
          </button>
          <span className="pb-2.5 text-xs text-ink-muted">Demo lots: L + batch (1 or 2) + size code 01–09 (sizes 0–8) + A/B/C, e.g. L105B, L206C.</span>
        </form>
        <div className="mt-3">
          <ErrorNote>{err}</ErrorNote>
        </div>
      </Panel>

      {recallResult && <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{recallResult}</div>}

      {trace && (
        <div className="mt-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-4">
            <Stat label="Units in lot" value={trace.units.length} />
            <Stat label="In stock" value={trace.units.filter((u) => u.status === "in_stock").length} />
            <Stat label="In kits now" value={trace.units.filter((u) => u.status === "in_kit").length} />
            <Stat label="Implanted" value={trace.implanted.length} tone={trace.implanted.length ? "warn" : "default"} />
          </div>
          <Panel
            title={`Units — lot ${trace.lot}`}
            pad={false}
            actions={
              isMfr && (
                <button className="btn btn-sm border-red-200 bg-red-50 text-red-700 hover:bg-red-100" onClick={() => setRecallOpen(true)}>
                  <ShieldAlert className="h-4 w-4" /> Start recall
                </button>
              )
            }
          >
            <Table head={["Serial", "Size", "Status", "Owner", "Location", "Expiry"]}>
              {trace.units.map((u) => (
                <tr key={u.id}>
                  <Td mono>{u.serial}</Td>
                  <Td mono>{sizeNo(u.size_id)}</Td>
                  <Td>
                    <StatusBadge status={u.status} />
                  </Td>
                  <Td>{u.owner_name}</Td>
                  <Td>{u.location_name}</Td>
                  <Td>{fmtDate(u.expiry)}</Td>
                </tr>
              ))}
            </Table>
          </Panel>
          {trace.implanted.length > 0 && (
            <Panel title="Implanted patients" pad={false}>
              <Table head={["Serial", "Patient", "Hospital", "Surgeon", "Date"]}>
                {trace.implanted.map((r) => (
                  <tr key={r.serial}>
                    <Td mono>{r.serial}</Td>
                    <Td>{r.patient_ref}</Td>
                    <Td>{r.hospital_name}</Td>
                    <Td>{r.surgeon_name}</Td>
                    <Td>{fmtDate(r.used_at)}</Td>
                  </tr>
                ))}
              </Table>
            </Panel>
          )}
        </div>
      )}

      {recalls.data && recalls.data.recalls.length > 0 && (
        <Panel title="Recall history" pad={false} className="mt-6">
          <Table head={["Recall", "Lot", "Reason", "Quarantined", "Patients to notify", "Started"]}>
            {recalls.data.recalls.map((r) => (
              <tr key={r.id}>
                <Td mono>{r.id}</Td>
                <Td mono>
                  <button className="text-primary hover:underline" onClick={() => (setLot(r.lot), look(r.lot))}>
                    {r.lot}
                  </button>
                </Td>
                <Td>{r.reason}</Td>
                <Td className="tabular-nums">{r.units_quarantined}</Td>
                <Td className="tabular-nums">{r.units_implanted}</Td>
                <Td>
                  {fmtDateTime(r.created_at)} · {r.initiated_by_name}
                </Td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}

      <Modal
        open={recallOpen}
        onClose={() => setRecallOpen(false)}
        title={`Recall lot ${trace?.lot || ""}`}
        footer={
          <>
            <button className="btn btn-secondary btn-sm" onClick={() => setRecallOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-sm bg-red-700 text-white hover:bg-red-800" disabled={!reason.trim()} onClick={recall}>
              Quarantine lot
            </button>
          </>
        }
      >
        <p className="mb-4 text-sm text-ink-secondary">
          Every unit of this lot that is in stock or in a kit is quarantined at once and can no longer be packed. Implanted units are listed for
          patient follow-up through their hospitals. This is recorded in the audit log.
        </p>
        <Field label="Reason">
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. packaging seal failure reported" />
        </Field>
      </Modal>
      <DemoNote />
    </>
  );
}

export function goKit(id: string) {
  navigate("/app/kits", { id });
}
